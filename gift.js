/* A Gift, Wrapped in Light — hold the vessel, read the message. */
(() => {
  'use strict';

  const HOLD_MS = 1100;
  const PROMPT_TEXT = 'Hold to unveil';
  const DEFAULT_MESSAGE = 'For you.\n\nA little light, wrapped in quiet — because some things are better given than said.';
  const STORAGE_KEY = 'gift.message.v1';
  const SOUND_KEY = 'gift.sound.v1';

  const body = document.body;
  const gift = document.getElementById('gift');
  const giftWrap = document.getElementById('giftWrap');
  const ring = document.querySelector('#gift .progress circle');
  const prompt = document.getElementById('prompt');
  const message = document.getElementById('message');
  const messageText = document.getElementById('messageText');
  const messagePlain = document.getElementById('messagePlain');
  const column = document.getElementById('column');
  const status = document.getElementById('status');
  const writeBtn = document.getElementById('writeBtn');
  const soundBtn = document.getElementById('soundBtn');
  const rewrapBtn = document.getElementById('rewrap');
  const editor = document.getElementById('editor');
  const editorText = document.getElementById('editorText');
  const charCount = document.getElementById('charCount');
  const copyBtn = document.getElementById('copyBtn');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let text = readInitialMessage();
  let opened = false;
  let holding = false;
  let holdStart = 0;
  let frame = 0;
  let progress = 0;
  let hintTimer = 0;
  let revealTimer = 0;
  let resetTimer = 0;

  /* ---------------------------------------------------------------- message */

  function messageFromHash() {
    const hash = window.location.hash;
    if (!hash.startsWith('#g=')) return '';
    try {
      const base64 = hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const decoded = new TextDecoder().decode(bytes);
      return decoded.trim() ? decoded : '';
    } catch (_) {
      return '';
    }
  }

  function messageToHash(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return '#g=' + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function readInitialMessage() {
    const fromHash = messageFromHash();
    if (fromHash) return fromHash;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.trim()) return saved;
    } catch (_) { /* storage can be unavailable */ }
    return DEFAULT_MESSAGE;
  }

  function renderMessage() {
    messageText.textContent = '';
    messagePlain.textContent = text;
    const lines = text.split('\n');
    const step = Math.min(26, 1700 / Math.max(1, text.length));
    let index = 0;
    const fragment = document.createDocumentFragment();

    lines.forEach((line, lineIndex) => {
      line.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) {
          fragment.appendChild(document.createTextNode(' '));
          return;
        }
        const word = document.createElement('span');
        word.className = 'word';
        Array.from(part).forEach((character) => {
          const span = document.createElement('span');
          span.className = 'char';
          span.style.setProperty('--i', String(index++));
          span.style.setProperty('--step', step.toFixed(2) + 'ms');
          span.textContent = character;
          word.appendChild(span);
        });
        fragment.appendChild(word);
      });
      if (lineIndex < lines.length - 1) fragment.appendChild(document.createElement('br'));
    });

    messageText.appendChild(fragment);
  }

  /* ------------------------------------------------------------------ hold */

  function setProgress(value) {
    progress = value;
    if (ring) ring.style.strokeDashoffset = String(100 - value * 100);
  }

  function tick(now) {
    if (!holding) return;
    const value = Math.min(1, (now - holdStart) / HOLD_MS);
    setProgress(value);
    if (value >= 1) {
      holding = false;
      cancelAnimationFrame(frame);
      gift.classList.remove('is-holding');
      openGift();
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function onPointerDown(event) {
    if (opened || holding) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    try { gift.setPointerCapture(event.pointerId); } catch (_) { /* not fatal */ }
    holding = true;
    holdStart = performance.now();
    gift.classList.add('is-holding');
    unlockAudio();
    startHum();
    frame = requestAnimationFrame(tick);
  }

  function releaseHold() {
    if (!holding) return;
    holding = false;
    cancelAnimationFrame(frame);
    gift.classList.remove('is-holding');
    stopHum();
    if (progress < 1) {
      setProgress(0);
      nudge();
    }
  }

  function nudge() {
    window.clearTimeout(hintTimer);
    prompt.textContent = 'A little longer…';
    prompt.classList.add('is-hint');
    hintTimer = window.setTimeout(() => {
      prompt.textContent = PROMPT_TEXT;
      prompt.classList.remove('is-hint');
    }, 1400);
  }

  /* ------------------------------------------------------------- open/close */

  function openGift() {
    if (opened) return;
    opened = true;
    unlockAudio();
    stopHum();
    playOpenSound();
    vibrate(16);
    body.classList.add('is-opening');
    status.textContent = 'The gift is opening.';

    window.clearTimeout(revealTimer);
    revealTimer = window.setTimeout(() => {
      giftWrap.hidden = true;
      message.hidden = false;
      renderMessage();
      void message.offsetWidth;
      body.classList.add('is-revealed');
      status.textContent = 'The gift is open.';
    }, reduceMotion.matches ? 420 : 880);
  }

  function resetToGift(instant, done) {
    opened = false;
    holding = false;
    cancelAnimationFrame(frame);
    window.clearTimeout(revealTimer);
    window.clearTimeout(resetTimer);
    window.clearTimeout(hintTimer);
    stopHum();
    body.classList.remove('is-revealed');

    const finish = () => {
      message.hidden = true;
      messageText.textContent = '';
      messagePlain.textContent = '';
      body.classList.remove('is-opening');
      giftWrap.hidden = false;
      setProgress(0);
      prompt.textContent = PROMPT_TEXT;
      prompt.classList.remove('is-hint');
      if (typeof done === 'function') done();
    };

    if (instant || reduceMotion.matches) {
      finish();
      return;
    }
    resetTimer = window.setTimeout(finish, 620);
  }

  /* ------------------------------------------------------------------ sound */

  let audioCtx = null;
  let humOsc = null;
  let humGain = null;
  let soundOn = readSoundPreference();

  function readSoundPreference() {
    try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch (_) { return true; }
  }

  function unlockAudio() {
    if (!soundOn) return;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      try { audioCtx = new Ctx(); } catch (_) { return; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }

  function startHum() {
    if (!soundOn || !audioCtx) return;
    stopHum();
    const now = audioCtx.currentTime;
    humOsc = audioCtx.createOscillator();
    humGain = audioCtx.createGain();
    humOsc.type = 'sine';
    humOsc.frequency.setValueAtTime(96, now);
    humOsc.frequency.linearRampToValueAtTime(132, now + HOLD_MS / 1000);
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.linearRampToValueAtTime(0.05, now + 0.25);
    humOsc.connect(humGain).connect(audioCtx.destination);
    humOsc.start(now);
  }

  function stopHum() {
    if (!humOsc || !audioCtx) return;
    const now = audioCtx.currentTime;
    humGain.gain.cancelScheduledValues(now);
    humGain.gain.setValueAtTime(humGain.gain.value, now);
    humGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    humOsc.stop(now + 0.15);
    humOsc = null;
    humGain = null;
  }

  function playOpenSound() {
    if (!soundOn || !audioCtx) return;
    const now = audioCtx.currentTime;
    [528, 792, 1056].forEach((frequency, index) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const start = now + index * 0.04;
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09 / (index + 1), start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6 + index * 0.2);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 2);
    });
  }

  function updateSoundButton() {
    soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    soundBtn.textContent = soundOn ? 'Sound on' : 'Sound off';
  }

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* ignore */ }
  }

  /* ----------------------------------------------------------------- editor */

  function updateCount() {
    charCount.textContent = String(editorText.value.length);
  }

  function openEditor() {
    editorText.value = text;
    updateCount();
    if (typeof editor.showModal === 'function') {
      editor.showModal();
    } else {
      editor.setAttribute('open', '');
    }
    editorText.focus();
    const end = editorText.value.length;
    try { editorText.setSelectionRange(end, end); } catch (_) { /* ignore */ }
  }

  /* -------------------------------------------------------------------- init */

  function init() {
    updateSoundButton();
    setProgress(0);

    gift.addEventListener('pointerdown', onPointerDown);
    gift.addEventListener('pointerup', releaseHold);
    gift.addEventListener('pointercancel', releaseHold);
    gift.addEventListener('contextmenu', (event) => event.preventDefault());
    gift.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openGift();
      }
    });
    gift.addEventListener('click', (event) => {
      if (event.detail === 0) openGift();
    });

    rewrapBtn.addEventListener('click', () => {
      resetToGift(false, () => gift.focus({ preventScroll: true }));
      status.textContent = 'The gift is wrapped again. Hold it to open.';
    });

    writeBtn.addEventListener('click', openEditor);
    editorText.addEventListener('input', updateCount);

    editor.addEventListener('close', () => {
      if (editor.returnValue === 'save') {
        const value = editorText.value.trim();
        if (value) {
          text = value;
          try { localStorage.setItem(STORAGE_KEY, value); } catch (_) { /* ignore */ }
          if (window.location.hash) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
          resetToGift(true);
          status.textContent = 'Message saved. Hold the gift to open it.';
        }
      }
      editor.returnValue = '';
    });

    copyBtn.addEventListener('click', async () => {
      const value = editorText.value.trim() || text;
      const link = window.location.origin + window.location.pathname + messageToHash(value);
      try {
        await navigator.clipboard.writeText(link);
        copyBtn.textContent = 'Link copied';
      } catch (_) {
        copyBtn.textContent = 'Copy failed';
      }
      window.setTimeout(() => { copyBtn.textContent = 'Copy gift link'; }, 1800);
    });

    soundBtn.addEventListener('click', () => {
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch (_) { /* ignore */ }
      if (!soundOn) stopHum();
      updateSoundButton();
    });

    window.addEventListener('pointermove', (event) => {
      if (!opened) return;
      column.style.setProperty('--mx', ((event.clientX / window.innerWidth) * 100).toFixed(2) + '%');
      column.style.setProperty('--my', ((event.clientY / window.innerHeight) * 100).toFixed(2) + '%');
    }, { passive: true });

    window.addEventListener('blur', releaseHold);
    window.addEventListener('hashchange', () => {
      const fromHash = messageFromHash();
      if (fromHash) {
        text = fromHash;
        resetToGift(true);
      }
    });
  }

  init();
})();
