/* Share your activity — builds a Discord-style activity card from your own
   presence (via Lanyard) or from what you type. No backend, no Discord login. */
(function () {
  'use strict';

  var FONT = '"Inter", "Helvetica Neue", Arial, sans-serif';
  var EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

  var KICKERS = {
    playing: 'Playing a game',
    listening: 'Listening to',
    watching: 'Watching',
    competing: 'Competing in',
    custom: 'Custom status'
  };

  var STATUS_COLORS = { online: '#23a55a', idle: '#f0b232', dnd: '#f23f43', offline: '#80848e' };

  var SHARE_KEYS = {
    name: 'fName', handle: 'fHandle', avatar: 'fAvatar', type: 'fType', status: 'fStatus',
    title: 'fTitle', details: 'fDetails', state: 'fState', started: 'fStarted',
    art: 'fArt', buttonLabel: 'fButtonLabel', buttonUrl: 'fButtonUrl'
  };

  var DEFAULTS = {
    fName: 'Dante', fHandle: 'devilmaycry', fAvatar: '', fType: 'playing', fStatus: 'online',
    fTitle: 'Minecraft', fDetails: 'hypixel.net', fState: 'Survival · day 412', fArt: '⛏️',
    fButtonLabel: 'hypixel.net', fButtonUrl: 'https://hypixel.net'
  };

  var el = {};
  var card = null;
  var mode = 'designer';
  var liveData = null;
  var liveId = '';
  var liveTimer = null;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function isUrl(value) { return /^https?:\/\//i.test(String(value || '')); }

  function cssUrl(value) { return String(value).replace(/"/g, '%22').replace(/\)/g, '%29'); }

  function setStatus(message, kind) {
    el.status.textContent = message;
    el.status.className = 'status' + (kind ? ' is-' + kind : '');
  }

  function setLiveStatus(message, kind) {
    el.liveStatus.textContent = message;
    el.liveStatus.className = 'status' + (kind ? ' is-' + kind : '');
  }

  /* ── the designed card ─────────────────────────────────────────── */

  function readDesigner() {
    return {
      name: el.fName.value.trim(),
      handle: el.fHandle.value.trim(),
      avatar: el.fAvatar.value.trim(),
      type: el.fType.value,
      status: el.fStatus.value,
      title: el.fTitle.value.trim(),
      details: el.fDetails.value.trim(),
      state: el.fState.value.trim(),
      started: el.fStarted.value,
      art: el.fArt.value.trim(),
      buttonLabel: el.fButtonLabel.value.trim(),
      buttonUrl: el.fButtonUrl.value.trim()
    };
  }

  function designerCard() {
    var d = readDesigner();
    var started = d.started ? new Date(d.started).getTime() : NaN;
    return {
      name: d.name || 'Your name',
      handle: d.handle || 'yourname',
      avatar: d.avatar,
      status: d.status,
      kicker: KICKERS[d.type] || KICKERS.playing,
      title: d.title || 'Something',
      details: d.details,
      state: d.state,
      art: d.art,
      started: isFinite(started) ? started : null,
      button: d.buttonLabel && isUrl(d.buttonUrl) ? { label: d.buttonLabel, url: d.buttonUrl } : null
    };
  }

  /* ── painting the card ─────────────────────────────────────────── */

  function paint(next) {
    card = next;

    el.cardName.textContent = next.name;
    el.cardTag.textContent = next.handle ? '@' + next.handle : '';
    el.cardStatus.dataset.status = next.status || 'online';

    if (isUrl(next.avatar)) {
      el.cardAvatar.style.backgroundImage = 'url("' + cssUrl(next.avatar) + '")';
      el.cardAvatar.textContent = '';
    } else {
      el.cardAvatar.style.backgroundImage = '';
      el.cardAvatar.textContent = (next.name || '?').charAt(0).toUpperCase();
    }

    el.cardKicker.textContent = next.kicker;
    el.cardTitle.textContent = next.title;
    el.cardDetail.textContent = next.details;
    el.cardDetail.hidden = !next.details;
    el.cardState.textContent = next.state;
    el.cardState.hidden = !next.state;

    if (isUrl(next.art)) {
      el.cardArt.style.backgroundImage = 'url("' + cssUrl(next.art) + '")';
      el.cardArt.textContent = '';
    } else {
      el.cardArt.style.backgroundImage = '';
      el.cardArt.textContent = next.art || '·';
    }

    if (next.button) {
      el.cardButton.hidden = false;
      el.cardButton.textContent = next.button.label;
      el.cardButton.href = next.button.url;
    } else {
      el.cardButton.hidden = true;
      el.cardButton.removeAttribute('href');
    }

    updateTime();
  }

  function elapsedText(started) {
    var seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : pad2(m) + ':' + pad2(s);
  }

  function updateTime() {
    if (!card || !card.started) {
      el.cardTime.hidden = true;
      el.cardTime.textContent = '';
      return;
    }
    el.cardTime.hidden = false;
    el.cardTime.textContent = elapsedText(card.started) + ' elapsed';
  }

  /* ── share link ────────────────────────────────────────────────── */

  function encodeState(value) {
    var bytes = new TextEncoder().encode(JSON.stringify(value));
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeState(text) {
    var padded = text.replace(/-/g, '+').replace(/_/g, '/');
    while (padded.length % 4) padded += '=';
    var binary = atob(padded);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function shareLink() {
    return location.origin + location.pathname + '#c=' + encodeState(readDesigner());
  }

  function applyHash() {
    var match = /^#c=(.+)$/.exec(location.hash || '');
    if (!match) return false;
    try {
      var state = decodeState(match[1]);
      Object.keys(SHARE_KEYS).forEach(function (key) {
        var input = document.getElementById(SHARE_KEYS[key]);
        if (input && typeof state[key] === 'string') input.value = state[key];
      });
      return true;
    } catch (err) {
      return false;
    }
  }

  function copyShareLink() {
    var url = shareLink();
    history.replaceState(null, '', '#c=' + encodeState(readDesigner()));

    var done = function () { setStatus('Share link copied — anyone opening it sees this card.', 'ok'); };
    var fallback = function () { setStatus('Copy this link: ' + url); };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, fallback);
    } else {
      fallback();
    }
  }

  /* ── live presence (Lanyard) ───────────────────────────────────── */

  function avatarUrl(user) {
    if (!user || !user.avatar) return '';
    var ext = user.avatar.indexOf('a_') === 0 ? 'gif' : 'png';
    return 'https://cdn.discordapp.com/avatars/' + user.id + '/' + user.avatar + '.' + ext + '?size=128';
  }

  function activityArt(activity) {
    var asset = activity.assets && activity.assets.large_image;
    if (!asset) return '';
    if (asset.indexOf('mp:') === 0) return asset.replace('mp:', 'https://media.discordapp.net/');
    if (!activity.application_id) return '';
    return 'https://cdn.discordapp.com/app-assets/' + activity.application_id + '/' + asset + '.png';
  }

  function buttonFrom(url) {
    if (!url) return null;
    var label = url;
    try { label = new URL(url).hostname.replace(/^www\./, ''); } catch (err) { label = String(url); }
    return { label: label, url: String(url) };
  }

  function pickLiveActivity(data) {
    var activities = data.activities || [];
    var spotify = data.listening_to_spotify ? data.spotify : null;

    if (spotify) {
      return {
        kicker: 'Listening to Spotify',
        title: spotify.song || 'Spotify',
        details: spotify.artist || '',
        state: spotify.album || '',
        art: spotify.album_art_url || '',
        started: spotify.timestamps && spotify.timestamps.start ? spotify.timestamps.start : null,
        button: null
      };
    }

    var custom = null;
    var main = null;
    activities.forEach(function (activity) {
      if (activity.type === 4) {
        if (!custom) custom = activity;
      } else if (!main) {
        main = activity;
      }
    });

    if (main) {
      return {
        kicker: KICKERS.playing,
        title: main.name || 'Activity',
        details: main.details || '',
        state: main.state || '',
        art: activityArt(main),
        started: main.timestamps && main.timestamps.start ? main.timestamps.start : null,
        button: buttonFrom(main.buttons && main.buttons.length ? main.buttons[0] : '')
      };
    }

    if (custom) {
      var emoji = custom.emoji && custom.emoji.name ? custom.emoji.name : '';
      return {
        kicker: 'Custom status',
        title: custom.state || emoji || 'Custom status',
        details: '',
        state: '',
        art: emoji,
        started: null,
        button: null
      };
    }

    return null;
  }

  function paintLive(data) {
    liveData = data;
    var user = data.discord_user || {};
    var activity = pickLiveActivity(data);

    paint({
      name: user.global_name || user.username || 'Discord user',
      handle: user.username || '',
      avatar: avatarUrl(user),
      status: data.discord_status || 'offline',
      kicker: activity ? activity.kicker : 'No activity',
      title: activity ? activity.title : 'Nothing showing right now',
      details: activity ? activity.details : '',
      state: activity ? activity.state : '',
      art: activity ? activity.art : '🌙',
      started: activity ? activity.started : null,
      button: activity ? activity.button : null
    });
  }

  function connectLive(id, quiet) {
    if (!/^\d{15,25}$/.test(id)) {
      setLiveStatus('That is not a Discord user ID — it is the long number, not your username.', 'error');
      return;
    }

    liveId = id;
    if (!quiet) setLiveStatus('Reading your presence…', 'busy');

    fetch('https://api.lanyard.rest/v1/users/' + encodeURIComponent(id))
      .then(function (response) { return response.json(); })
      .then(function (payload) {
        if (!payload || !payload.success) {
          throw new Error((payload && payload.error && payload.error.message) || 'No presence for that account.');
        }
        paintLive(payload.data);
        setLiveStatus('Live from ' + (payload.data.discord_user.username || 'Discord') +
          ' · updated ' + new Date().toLocaleTimeString(), 'ok');
        startLiveRefresh();
      })
      .catch(function (err) {
        setLiveStatus((err && err.message ? err.message : 'Could not read that presence.') +
          ' — the account has to be in the Lanyard Discord server.', 'error');
      });
  }

  function startLiveRefresh() {
    clearInterval(liveTimer);
    if (!el.liveAuto.checked) return;
    liveTimer = setInterval(function () {
      if (liveId) connectLive(liveId, true);
    }, 15000);
  }

  /* ── image export ──────────────────────────────────────────────── */

  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!isUrl(src)) { resolve(null); return; }
      var image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = function () { resolve(image); };
      image.onerror = function () { resolve(null); };
      image.src = src;
    });
  }

  function roundedPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function truncate(ctx, text, maxWidth) {
    var value = String(text == null ? '' : text);
    if (ctx.measureText(value).width <= maxWidth) return value;
    var out = value;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) out = out.slice(0, -1);
    return out + '…';
  }

  function drawCard(data, avatarImage, artImage) {
    var W = 340;
    var pad = 22;
    var textBlock = 21 + (data.details ? 18 : 0) + (data.state ? 18 : 0) + (data.started ? 16 : 0);
    var artH = Math.max(62, textBlock);
    var H = pad + 84 + 14 + 24 + 32 + 16 + 20 + artH + 12 + (data.button ? 46 : 0) + pad;

    var scale = 2;
    var canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = Math.round(H) * scale;

    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    roundedPath(ctx, 0, 0, W, H, 16);
    ctx.fillStyle = '#1e1f22';
    ctx.fill();

    var cx = W / 2;
    var y = pad;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, y + 42, 42, 0, Math.PI * 2);
    ctx.clip();
    if (avatarImage) {
      ctx.drawImage(avatarImage, cx - 42, y, 84, 84);
    } else {
      ctx.fillStyle = '#5865f2';
      ctx.fillRect(cx - 42, y, 84, 84);
      ctx.fillStyle = '#fff';
      ctx.font = '700 34px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((data.name || '?').charAt(0).toUpperCase(), cx, y + 43);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx + 30, y + 72, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#1e1f22';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 30, y + 72, 8, 0, Math.PI * 2);
    ctx.fillStyle = STATUS_COLORS[data.status] || STATUS_COLORS.offline;
    ctx.fill();

    y += 84 + 14;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '700 19px ' + FONT;
    ctx.fillText(truncate(ctx, data.name, W - pad * 2), cx, y);
    y += 24;

    ctx.fillStyle = '#b5bac1';
    ctx.font = '400 14px ' + FONT;
    ctx.fillText(truncate(ctx, '@' + data.handle, W - pad * 2), cx, y);
    y += 32;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(W - pad, y);
    ctx.stroke();
    y += 16;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#b5bac1';
    ctx.font = '700 11px ' + FONT;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0.8px';
    ctx.fillText(String(data.kicker || '').toUpperCase(), pad, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    y += 20;

    var artX = pad;
    roundedPath(ctx, artX, y, 62, 62, 10);
    ctx.save();
    ctx.clip();
    if (artImage) {
      ctx.drawImage(artImage, artX, y, 62, 62);
    } else {
      ctx.fillStyle = '#2b2d31';
      ctx.fillRect(artX, y, 62, 62);
      ctx.fillStyle = '#e9ecf4';
      ctx.font = '28px ' + EMOJI_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(data.art || '·', artX + 31, y + 33);
    }
    ctx.restore();

    var textX = artX + 62 + 12;
    var textW = W - pad - textX;
    var ty = y + 2;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '600 15px ' + FONT;
    ctx.fillText(truncate(ctx, data.title, textW), textX, ty);
    ty += 21;

    ctx.fillStyle = '#dbdee1';
    ctx.font = '400 13px ' + FONT;
    if (data.details) { ctx.fillText(truncate(ctx, data.details, textW), textX, ty); ty += 18; }
    if (data.state) { ctx.fillText(truncate(ctx, data.state, textW), textX, ty); ty += 18; }
    if (data.started) {
      ctx.fillStyle = '#b5bac1';
      ctx.font = '400 12px ' + FONT;
      ctx.fillText(elapsedText(data.started) + ' elapsed', textX, ty);
    }

    y += artH + 12;

    if (data.button) {
      roundedPath(ctx, pad, y, W - pad * 2, 34, 8);
      ctx.fillStyle = '#4e5058';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '600 12px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncate(ctx, data.button.label, W - pad * 2 - 20), cx, y + 17);
    }

    return canvas;
  }

  var exportUrl = '';

  function showExport(url) {
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = url;
    el.exportImage.src = url;
    el.exportBox.hidden = false;
  }

  function downloadImage() {
    if (!card) return;
    setStatus('Rendering the image…', 'busy');

    Promise.all([loadImage(card.avatar), isUrl(card.art) ? loadImage(card.art) : Promise.resolve(null)])
      .then(function (images) {
        var canvas = drawCard(card, images[0], images[1]);
        canvas.toBlob(function (blob) {
          if (!blob) {
            setStatus('Could not render the image.', 'error');
            return;
          }
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url;
          link.download = 'discord-activity.png';
          document.body.appendChild(link);
          link.click();
          link.remove();
          showExport(url);
          setStatus('Image saved to your downloads.', 'ok');
        }, 'image/png');
      })
      .catch(function () {
        setStatus('Could not render the image — an image URL may be blocking the canvas.', 'error');
      });
  }

  /* ── wiring ────────────────────────────────────────────────────── */

  function localInputValue(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      'T' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  function setMode(next) {
    mode = next;
    var designer = next === 'designer';

    el.tabDesigner.classList.toggle('is-active', designer);
    el.tabLive.classList.toggle('is-active', !designer);
    el.tabDesigner.setAttribute('aria-selected', String(designer));
    el.tabLive.setAttribute('aria-selected', String(!designer));
    el.tabDesigner.tabIndex = designer ? 0 : -1;
    el.tabLive.tabIndex = designer ? -1 : 0;
    el.panelDesigner.hidden = !designer;
    el.panelLive.hidden = designer;

    if (designer) {
      paint(designerCard());
      setStatus('');
    } else if (liveData) {
      paintLive(liveData);
    }
  }

  function init() {
    el = {
      status: document.getElementById('status'),
      liveStatus: document.getElementById('liveStatus'),
      cardName: document.getElementById('cardName'),
      cardTag: document.getElementById('cardTag'),
      cardAvatar: document.getElementById('cardAvatar'),
      cardStatus: document.getElementById('cardStatus'),
      cardKicker: document.getElementById('cardKicker'),
      cardArt: document.getElementById('cardArt'),
      cardTitle: document.getElementById('cardTitle'),
      cardDetail: document.getElementById('cardDetail'),
      cardState: document.getElementById('cardState'),
      cardTime: document.getElementById('cardTime'),
      cardButton: document.getElementById('cardButton'),
      tabDesigner: document.getElementById('tabDesigner'),
      tabLive: document.getElementById('tabLive'),
      panelDesigner: document.getElementById('panelDesigner'),
      panelLive: document.getElementById('panelLive'),
      liveForm: document.getElementById('liveForm'),
      liveId: document.getElementById('liveId'),
      liveAuto: document.getElementById('liveAuto'),
      exportBox: document.getElementById('exportBox'),
      exportImage: document.getElementById('exportImage')
    };

    Object.keys(SHARE_KEYS).forEach(function (key) {
      el[SHARE_KEYS[key]] = document.getElementById(SHARE_KEYS[key]);
    });

    el.fStarted.value = localInputValue(new Date(Date.now() - 42 * 60000));

    var shared = applyHash();
    paint(designerCard());
    if (shared) setStatus('Loaded a shared card — edit anything and share it again.', 'ok');

    Object.keys(SHARE_KEYS).forEach(function (key) {
      var input = el[SHARE_KEYS[key]];
      input.addEventListener('input', function () {
        if (mode === 'designer') paint(designerCard());
      });
      input.addEventListener('change', function () {
        if (mode === 'designer') paint(designerCard());
      });
    });

    el.tabDesigner.addEventListener('click', function () { setMode('designer'); });
    el.tabLive.addEventListener('click', function () { setMode('live'); });

    /* Pasting a share link into this tab should load that card. */
    window.addEventListener('hashchange', function () {
      if (applyHash()) {
        setMode('designer');
        paint(designerCard());
        setStatus('Loaded a shared card — edit anything and share it again.', 'ok');
      }
    });

    el.liveForm.addEventListener('submit', function (event) {
      event.preventDefault();
      connectLive(el.liveId.value.trim(), false);
    });

    el.liveAuto.addEventListener('change', function () {
      if (el.liveAuto.checked && liveId) startLiveRefresh();
      else clearInterval(liveTimer);
    });

    document.getElementById('copyLink').addEventListener('click', copyShareLink);
    document.getElementById('downloadPng').addEventListener('click', downloadImage);

    document.getElementById('resetCard').addEventListener('click', function () {
      Object.keys(DEFAULTS).forEach(function (id) {
        el[id].value = DEFAULTS[id];
      });
      el.fStarted.value = localInputValue(new Date(Date.now() - 42 * 60000));
      history.replaceState(null, '', location.pathname);
      paint(designerCard());
      setStatus('Card reset.', 'ok');
    });

    setInterval(updateTime, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
