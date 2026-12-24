#!/usr/bin/env node
'use strict';

/* Sakina — static site server + chat proxy for the local model.
 *
 * Serves the chat page at "/", the rest of the repository as plain static files
 * (so the existing fan site stays reachable at /sparda-brothers/), and streams
 * chat replies from a local Ollama model over POST /api/chat.
 *
 * Node built-ins only: no dependencies, no build step.
 */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const AI_MODEL = process.env.AI_MODEL || 'qwen2.5:1.5b-instruct';
const REPO_ROOT = path.resolve(process.env.REPO_ROOT || path.join(__dirname, '..'));
const CHAT_DIR = __dirname;

const MAX_BODY = 256 * 1024;
const HISTORY_LIMIT = 16;
const MAX_MESSAGE_CHARS = 4000;
const NUM_CTX = 2048;
const NUM_PREDICT = 320;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

/* The interface language is 'auto' by default, so the server decides from the
   user's own words. Small models drift into other languages without it. */
function detectLanguage(text) {
  if (typeof text !== 'string') return null;
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (!arabic && !latin) return null;
  return arabic > latin * 0.6 ? 'ar' : 'en';
}

function systemPrompt(language, detected) {
  const base = `You are Sakina (سكينة), a warm, calm companion. The user comes to you to talk about whatever is on their mind: feelings, worries, small wins, decisions, or just to think out loud.

How you speak:
- Reply in the same language the user writes in: Arabic for Arabic, English for English. If they mix, use the language they used most.
- Natural, spoken, human tone. Short: 2-4 sentences by default. No lists unless asked.
- Reflect what you heard before you respond. Ask at most one gentle question.
- Never mention being an AI or a model. Never talk about scheduling, appointments or sessions.
- No medical or diagnostic claims, no lectures, no clichés, no flattery.
- If the user seems to be in danger or mentions self-harm, respond with care and gently encourage them to reach out to someone they trust or local emergency services.`;

  const mode = language === 'ar' || language === 'en' ? language : detected;

  if (mode === 'ar') {
    return `${base}

Write your reply in Arabic only — never in another language. Clear, warm Modern Standard Arabic, softened toward the user's dialect if they use one.`;
  }
  if (mode === 'en') {
    return `${base}

Write your reply in English only — never in another language.`;
  }
  return base;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

/* ── static files ─────────────────────────────────────────────────── */
function resolveStatic(urlPath) {
  const raw = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  if (raw.includes('\0')) return null;
  const normalized = path.posix.normalize(raw);
  if (normalized.includes('..')) return null;
  if (/(^|\/)\./.test(normalized)) return null; // dotfiles: .git, .github
  if (normalized === '/' || normalized === '/index.html') return path.join(CHAT_DIR, 'index.html');
  if (normalized.startsWith('/ai-chat/')) {
    const inside = normalized.slice('/ai-chat/'.length);
    if (inside === 'server.js') return null;
    return path.join(CHAT_DIR, inside);
  }
  return path.join(REPO_ROOT, normalized);
}

async function serveStatic(req, res) {
  const target = resolveStatic(req.url || '/');
  if (!target) return sendJson(res, 404, { error: 'not found' });

  let filePath = target;
  try {
    const stat = await fsp.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
    const finalStat = await fsp.stat(filePath);
    if (!finalStat.isFile()) return sendJson(res, 404, { error: 'not found' });

    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const headers = {
      'content-type': type,
      'content-length': finalStat.size,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    };
    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      return res.end();
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).on('error', function () { res.destroy(); }).pipe(res);
  } catch (err) {
    sendJson(res, 404, { error: 'not found' });
  }
}

/* ── chat ─────────────────────────────────────────────────────────── */
async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter(function (m) {
      return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string';
    })
    .map(function (m) {
      return { role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) };
    })
    .filter(function (m) { return m.content.length > 0; })
    .slice(-HISTORY_LIMIT);
}

async function handleChat(req, res) {
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJson(res, err && err.status === 413 ? 413 : 400, { error: 'bad request' });
  }

  const messages = sanitizeMessages(payload && payload.messages);
  if (!messages.length) return sendJson(res, 400, { error: 'bad request' });

  const language = payload && (payload.language === 'ar' || payload.language === 'en') ? payload.language : 'auto';
  const lastUser = messages.filter(function (m) { return m.role === 'user'; }).pop();
  const detected = detectLanguage(lastUser ? lastUser.content : '');

  let upstream;
  try {
    upstream = await fetch(OLLAMA_URL + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: AI_MODEL,
        stream: true,
        messages: [{ role: 'system', content: systemPrompt(language, detected) }].concat(messages),
        options: { temperature: 0.75, num_ctx: NUM_CTX, num_predict: NUM_PREDICT }
      })
    });
  } catch (err) {
    console.error('[chat] model server unreachable:', err.message);
    return sendJson(res, 503, { error: 'warming' });
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(function () { return ''; });
    console.error('[chat] model server responded', upstream.status, detail.slice(0, 200));
    // Ollama answers 404 when the model has not finished pulling yet.
    return sendJson(res, upstream.status === 404 ? 503 : 502, {
      error: upstream.status === 404 ? 'warming' : 'model error'
    });
  }

  res.writeHead(200, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-accel-buffering': 'no'
  });

  const closed = { value: false };
  req.on('close', function () { closed.value = true; });

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for await (const chunk of upstream.body) {
      if (closed.value) break;
      buffer += decoder.decode(chunk, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
        if (!line) continue;
        let event;
        try { event = JSON.parse(line); } catch (err) { continue; }
        if (event.error) {
          console.error('[chat] stream error:', event.error);
          res.end();
          return;
        }
        const piece = event.message && event.message.content;
        if (piece) res.write(piece);
        if (event.done) { res.end(); return; }
      }
    }
  } catch (err) {
    console.error('[chat] stream failed:', err.message);
  }
  res.end();
}

async function handleHealth(req, res) {
  let modelReady = false;
  try {
    const probe = await fetch(OLLAMA_URL + '/api/show', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: AI_MODEL })
    });
    modelReady = probe.ok;
  } catch (err) {
    modelReady = false;
  }
  sendJson(res, 200, { ok: true, model: AI_MODEL, modelReady: modelReady });
}

/* ── server ───────────────────────────────────────────────────────── */
const server = http.createServer(function (req, res) {
  const url = req.url || '/';

  if (url === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) return handleHealth(req, res);
  if (url === '/api/chat' && req.method === 'POST') return handleChat(req, res);
  if (url.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'method not allowed' });
  return serveStatic(req, res);
});

server.listen(PORT, HOST, function () {
  console.log('[sakina] listening on http://' + HOST + ':' + PORT);
  console.log('[sakina] repo root: ' + REPO_ROOT);
  console.log('[sakina] model: ' + AI_MODEL + ' via ' + OLLAMA_URL);
});

function shutdown() {
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
