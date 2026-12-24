/* Sakina — bilingual (Arabic / English) chat front end.
   No dependencies. Talks to the local model through POST /api/chat. */
(function () {
  'use strict';

  const STRINGS = {
    en: {
      eyebrow: 'A quiet place',
      greeting: "What's on your mind?",
      greetingAlt: 'ما الذي يشغل بالك؟',
      lede: 'Talk freely in Arabic or English. No account, no judgement — just a calm place to think out loud.',
      placeholder: "Say what's on your mind…",
      inputLabel: 'Your message',
      send: 'Send',
      stop: 'Stop',
      hint: 'Enter to send · Shift + Enter for a new line',
      note: 'Replies come from a small language model running on this server. Your conversation stays in this browser.',
      newChat: 'New chat',
      warming: 'The model is still waking up — give it a moment, then try again.',
      error: "I couldn't reach the model just now.",
      retry: 'Try again',
      emptyReply: 'The model sent an empty reply.'
    },
    ar: {
      eyebrow: 'مكان هادئ',
      greeting: 'ما الذي يشغل بالك؟',
      greetingAlt: "What's on your mind?",
      lede: 'تحدّث بحرية بالعربية أو الإنجليزية. بدون حساب وبدون حكم — مكان هادئ لتفكّر بصوت عالٍ.',
      placeholder: 'قل ما في نفسك…',
      inputLabel: 'رسالتك',
      send: 'إرسال',
      stop: 'إيقاف',
      hint: 'Enter للإرسال · Shift + Enter لسطر جديد',
      note: 'الردود تأتي من نموذج لغوي صغير يعمل على هذا الخادم. تبقى محادثتك في هذا المتصفح.',
      newChat: 'محادثة جديدة',
      warming: 'النموذج ما زال يستيقظ — انتظر لحظة ثم حاول مرة أخرى.',
      error: 'تعذّر الوصول إلى النموذج الآن.',
      retry: 'حاول مرة أخرى',
      emptyReply: 'أرسل النموذج ردًّا فارغًا.'
    }
  };

  const SUGGESTIONS = [
    { en: "I'm stressed about work", ar: 'أنا متوتر من الشغل' },
    { en: 'Help me think through a decision', ar: 'ساعدني أفكّر في قرار' },
    { en: 'I just need to vent', ar: 'أحتاج أفضفض' },
    { en: 'Say something calming', ar: 'قل لي شيئًا يهدّئني' }
  ];

  const STORE_KEY = 'sakina.chat.v1';
  const AVATAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M15.6 3.2a9 9 0 1 0 5.2 12.4A7.4 7.4 0 0 1 15.6 3.2Z" fill="currentColor" opacity=".9"/></svg>';

  const els = {
    thread: document.getElementById('thread'),
    welcome: document.getElementById('welcome'),
    chips: document.getElementById('chips'),
    form: document.getElementById('composer'),
    input: document.getElementById('input'),
    send: document.getElementById('send'),
    banner: document.getElementById('banner'),
    newChat: document.getElementById('newChat'),
    langBtns: Array.prototype.slice.call(document.querySelectorAll('.lang-btn'))
  };

  const state = {
    lang: 'auto',
    uiLang: 'en',
    messages: [],
    streaming: false,
    controller: null
  };

  /* ── helpers ─────────────────────────────────────────────────────── */
  function t(key) {
    const dict = STRINGS[state.uiLang] || STRINGS.en;
    return dict[key] || STRINGS.en[key] || key;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* Very small markdown subset: bold, inline code, bullet lines, paragraphs. */
  function renderMarkdown(text) {
    let out = escapeHtml(text);
    out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|\n)[ \t]*[-*•][ \t]+/g, '$1• ');
    out = out.replace(/\n{2,}/g, '</p><p>');
    out = out.replace(/\n/g, '<br>');
    return '<p>' + out + '</p>';
  }

  function detectLang(text) {
    const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    if (!arabic && !latin) return null;
    return arabic > latin * 0.6 ? 'ar' : 'en';
  }

  function uiLangFor() {
    if (state.lang === 'ar' || state.lang === 'en') return state.lang;
    const draft = els.input ? els.input.value : '';
    const fromDraft = detectLang(draft);
    if (fromDraft) return fromDraft;
    for (let i = state.messages.length - 1; i >= 0; i -= 1) {
      if (state.messages[i].role === 'user') {
        return detectLang(state.messages[i].content) || 'en';
      }
    }
    return 'en';
  }

  function persist() {
    try {
      const messages = state.messages
        .filter(function (m) { return m.content && m.content.trim(); })
        .map(function (m) { return { role: m.role, content: m.content }; });
      localStorage.setItem(STORE_KEY, JSON.stringify({ lang: state.lang, messages: messages }));
    } catch (err) { /* storage can be unavailable; the chat still works */ }
  }

  function restore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !Array.isArray(saved.messages)) return;
      if (saved.lang === 'auto' || saved.lang === 'en' || saved.lang === 'ar') state.lang = saved.lang;
      state.messages = saved.messages
        .filter(function (m) {
          return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string';
        })
        .slice(-60);
    } catch (err) { /* ignore a corrupt entry */ }
  }

  /* ── language / direction ────────────────────────────────────────── */
  function applyLanguage() {
    const lang = uiLangFor();
    state.uiLang = lang;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-ph]'), function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-aria]'), function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
    els.langBtns.forEach(function (btn) {
      const active = btn.getAttribute('data-lang') === state.lang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    renderChips();
    updateSendState();
  }

  function renderChips() {
    els.chips.textContent = '';
    SUGGESTIONS.forEach(function (item) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      const primary = document.createElement('span');
      primary.textContent = item[state.uiLang] || item.en;
      const alt = document.createElement('span');
      alt.className = 'chip-alt';
      alt.lang = state.uiLang === 'ar' ? 'en' : 'ar';
      alt.textContent = state.uiLang === 'ar' ? item.en : item.ar;
      btn.appendChild(primary);
      btn.appendChild(alt);
      btn.addEventListener('click', function () { send(primary.textContent); });
      li.appendChild(btn);
      els.chips.appendChild(li);
    });
  }

  /* ── rendering ───────────────────────────────────────────────────── */
  function messageNode(msg) {
    const wrap = document.createElement('div');
    wrap.className = 'msg msg--' + msg.role;
    if (msg.role === 'assistant') {
      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.innerHTML = AVATAR_SVG;
      wrap.appendChild(avatar);
    }
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    /* Each message follows its own script direction, so English stays readable
       inside the Arabic (RTL) layout and vice versa. */
    bubble.dir = 'auto';
    if (msg.role === 'assistant') bubble.innerHTML = renderMarkdown(msg.content || '');
    else bubble.textContent = msg.content;
    wrap.appendChild(bubble);
    return wrap;
  }

  function showWelcome() {
    els.welcome.hidden = state.messages.length > 0;
  }

  function renderThread() {
    Array.prototype.slice.call(els.thread.querySelectorAll('.msg')).forEach(function (n) { n.remove(); });
    state.messages.forEach(function (msg) { els.thread.appendChild(messageNode(msg)); });
    showWelcome();
    scrollToEnd(true);
  }

  function scrollToEnd(force) {
    const nearBottom = els.thread.scrollHeight - els.thread.scrollTop - els.thread.clientHeight < 140;
    if (force || nearBottom) els.thread.scrollTop = els.thread.scrollHeight;
  }

  function thinking() {
    return '<span class="dots" role="status"><span></span><span></span><span></span></span>';
  }

  function paintStreaming(bubble, text) {
    bubble.innerHTML = renderMarkdown(text).replace(/<\/p>$/, '<span class="caret"></span></p>');
  }

  /* ── composer ────────────────────────────────────────────────────── */
  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 144) + 'px';
  }

  function updateSendState() {
    if (state.streaming) {
      els.send.disabled = false;
      els.send.setAttribute('aria-label', t('stop'));
      return;
    }
    els.send.setAttribute('aria-label', t('send'));
    els.send.disabled = !els.input.value.trim();
  }

  function setStreaming(on) {
    state.streaming = on;
    els.send.classList.toggle('is-streaming', on);
    els.input.readOnly = on;
    updateSendState();
  }

  /* ── model status ────────────────────────────────────────────────── */
  let statusTimer = null;

  async function checkModel() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const info = await res.json();
      if (info && info.modelReady) {
        els.banner.hidden = true;
        els.banner.textContent = '';
        if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
      } else {
        els.banner.textContent = t('warming');
        els.banner.hidden = false;
        if (!statusTimer) statusTimer = setInterval(checkModel, 5000);
      }
    } catch (err) {
      els.banner.textContent = t('warming');
      els.banner.hidden = false;
    }
  }

  /* ── conversation ────────────────────────────────────────────────── */
  function history() {
    return state.messages
      .filter(function (m) { return m.content && m.content.trim(); })
      .slice(-16)
      .map(function (m) { return { role: m.role, content: m.content }; });
  }

  async function requestReply() {
    const assistant = { role: 'assistant', content: '' };
    state.messages.push(assistant);

    const node = messageNode(assistant);
    const bubble = node.querySelector('.bubble');
    bubble.innerHTML = thinking();
    els.thread.appendChild(node);
    scrollToEnd(true);

    setStreaming(true);
    const controller = new AbortController();
    state.controller = controller;
    let text = '';

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: history(), language: state.lang }),
        signal: controller.signal
      });

      if (!res.ok) {
        const info = await res.json().catch(function () { return {}; });
        const error = new Error(info && info.error === 'warming' ? 'warming' : 'error');
        error.kind = info && info.error === 'warming' ? 'warming' : 'error';
        throw error;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      while (!done) {
        const chunk = await reader.read();
        done = chunk.done;
        if (chunk.value) {
          text += decoder.decode(chunk.value, { stream: true });
          assistant.content = text;
          paintStreaming(bubble, text);
          scrollToEnd(false);
        }
      }

      assistant.content = text.trim();
      if (!assistant.content) throw Object.assign(new Error('empty'), { kind: 'empty' });
      bubble.innerHTML = renderMarkdown(assistant.content);
      els.banner.hidden = true;
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      if (aborted && assistant.content.trim()) {
        bubble.innerHTML = renderMarkdown(assistant.content.trim());
      } else if (aborted) {
        state.messages.pop();
        node.remove();
      } else {
        state.messages.pop();
        node.classList.add('is-error');
        const message = err && err.kind === 'warming' ? t('warming')
          : err && err.kind === 'empty' ? t('emptyReply')
            : t('error');
        bubble.innerHTML = '<p>' + escapeHtml(message) + '</p>';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'retry-btn';
        retry.textContent = t('retry');
        retry.addEventListener('click', function () {
          node.remove();
          requestReply();
        });
        bubble.appendChild(retry);
        if (err && err.kind === 'warming') checkModel();
      }
    } finally {
      state.controller = null;
      setStreaming(false);
      persist();
      els.input.focus();
    }
  }

  async function send(text) {
    const value = (typeof text === 'string' ? text : els.input.value).trim();
    if (!value || state.streaming) return;

    els.input.value = '';
    autoGrow();
    updateSendState();

    state.messages.push({ role: 'user', content: value });
    els.thread.appendChild(messageNode(state.messages[state.messages.length - 1]));
    showWelcome();
    applyLanguage();
    scrollToEnd(true);
    persist();

    await requestReply();
  }

  function stop() {
    if (state.controller) state.controller.abort();
  }

  function newChat() {
    if (state.controller) state.controller.abort();
    state.messages = [];
    persist();
    renderThread();
    els.input.focus();
  }

  /* ── events ──────────────────────────────────────────────────────── */
  els.form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (state.streaming) { stop(); return; }
    send();
  });

  els.input.addEventListener('input', function () {
    autoGrow();
    updateSendState();
    if (state.lang === 'auto') {
      const next = uiLangFor();
      if (next !== state.uiLang) applyLanguage();
    }
  });

  els.input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!state.streaming) send();
    }
  });

  els.newChat.addEventListener('click', newChat);

  els.langBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.lang = btn.getAttribute('data-lang');
      applyLanguage();
      persist();
      els.input.focus();
    });
  });

  /* ── boot ────────────────────────────────────────────────────────── */
  restore();
  applyLanguage();
  renderThread();
  autoGrow();
  els.input.focus();
  checkModel();
})();
