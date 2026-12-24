/* Discord Activity — turns your own Discord data export into real numbers.
   No dependencies and no network calls: every file is read in this tab. */
(function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var DAY_MS = 86400000;

  /* ── helpers ───────────────────────────────────────────────────── */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmt(n) { return Number(n).toLocaleString(); }

  function plural(n, word) { return n === 1 ? word : word + 's'; }

  function fmtDay(key) {
    var d = new Date(key + 'T12:00:00Z');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function fmtMonthLong(ms) {
    return new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function fmtMonthKey(key) {
    var parts = key.split('-');
    return MONTHS[Number(parts[1]) - 1] + ' ' + parts[0];
  }

  /* ── CSV ───────────────────────────────────────────────────────── */

  function parseCsv(text) {
    var rows = [];
    var row = [];
    var field = '';
    var quoted = false;
    var i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    var len = text.length;

    for (; i < len; i++) {
      var c = text.charAt(i);
      if (quoted) {
        if (c === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i++; }
          else quoted = false;
        } else {
          field += c;
        }
      } else if (c === '"') {
        quoted = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (c !== '\r') {
        field += c;
      }
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function columnIndex(header, names, fallback) {
    for (var i = 0; i < header.length; i++) {
      if (names.indexOf(header[i].trim().toLowerCase()) !== -1) return i;
    }
    return fallback;
  }

  /* Discord exports timestamps in UTC; older packages omit the timezone. */
  function parseTimestamp(raw) {
    if (!raw) return NaN;
    var s = raw.trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
    if (!s) return NaN;
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z';
    return Date.parse(s);
  }

  /* ── parsing a data package ────────────────────────────────────── */

  function parseIndex(text, index) {
    var rows = parseCsv(text);
    if (rows.length < 2) return;
    var header = rows[0];
    var idCol = columnIndex(header, ['channelid', 'channel id'], 1);
    var guildIdCol = columnIndex(header, ['guildid', 'guild id'], 2);
    var channelCol = columnIndex(header, ['channelname', 'channel name'], -1);
    var guildCol = columnIndex(header, ['guildname', 'guild name'], -1);

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var id = (row[idCol] || '').trim();
      if (!id) continue;
      index[id] = {
        guildId: guildIdCol >= 0 ? (row[guildIdCol] || '').trim() : '',
        guildName: guildCol >= 0 ? (row[guildCol] || '').trim() : '',
        channelName: channelCol >= 0 ? (row[channelCol] || '').trim() : ''
      };
    }
  }

  function emptyStats() {
    var grid = [];
    for (var w = 0; w < 7; w++) grid.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    return {
      total: 0,
      attachments: 0,
      lengthSum: 0,
      first: Infinity,
      last: -Infinity,
      months: Object.create(null),
      hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      grid: grid,
      days: Object.create(null),
      channels: Object.create(null),
      channelMeta: Object.create(null),
      servers: Object.create(null)
    };
  }

  function parseMessages(text, channelId, index, stats) {
    var rows = parseCsv(text);
    if (rows.length < 2) return;

    var header = rows[0];
    var tsCol = columnIndex(header, ['timestamp', 'date'], 1);
    var bodyCol = columnIndex(header, ['contents', 'content', 'message'], 2);
    var attCol = columnIndex(header, ['attachments', 'attachment'], 3);

    var meta = index[channelId];
    var label = meta && meta.channelName
      ? '#' + meta.channelName
      : (meta && !meta.guildId ? 'Direct message' : '#' + channelId);
    var server = meta && meta.guildId
      ? (meta.guildName || 'Server ' + meta.guildId)
      : 'Direct messages';

    stats.channelMeta[channelId] = { label: label, server: server };

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      if (!row || !row.length) continue;
      var time = parseTimestamp(row[tsCol]);
      if (!isFinite(time)) continue;

      var body = bodyCol >= 0 ? (row[bodyCol] || '') : '';
      var attachment = attCol >= 0 ? (row[attCol] || '').trim() : '';

      stats.total++;
      stats.lengthSum += body.length;
      if (attachment && attachment !== '[]') stats.attachments++;
      if (time < stats.first) stats.first = time;
      if (time > stats.last) stats.last = time;

      var d = new Date(time);
      var hour = d.getHours();
      var monthKey = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      var dayKey = monthKey + '-' + pad2(d.getDate());

      stats.months[monthKey] = (stats.months[monthKey] || 0) + 1;
      stats.days[dayKey] = (stats.days[dayKey] || 0) + 1;
      stats.hours[hour]++;
      stats.grid[(d.getDay() + 6) % 7][hour]++;
      stats.channels[channelId] = (stats.channels[channelId] || 0) + 1;
      stats.servers[server] = (stats.servers[server] || 0) + 1;
    }
  }

  function ranked(counts, labelFor) {
    return Object.keys(counts).map(function (key) {
      return { key: key, label: labelFor ? labelFor(key) : key, count: counts[key] };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  /* Fill a continuous month range so gaps show up as empty months. */
  function monthRange(firstKey, lastKey) {
    var from = firstKey.split('-');
    var y = Number(from[0]);
    var m = Number(from[1]) - 1;
    var out = [];
    while (out.length < 600) {
      var key = y + '-' + pad2(m + 1);
      out.push(key);
      if (key === lastKey) break;
      m++;
      if (m > 11) { m = 0; y++; }
    }
    return out;
  }

  function analyze(entries) {
    var index = Object.create(null);
    var messageFiles = [];

    entries.forEach(function (entry) {
      if (/^index\.csv$/i.test(entry.name)) parseIndex(entry.text, index);
      else if (/\.csv$/i.test(entry.name)) messageFiles.push(entry);
    });

    var stats = emptyStats();
    messageFiles.forEach(function (entry) {
      var match = /^c(\d+)\.csv$/i.exec(entry.name);
      var channelId = match ? match[1] : entry.name.replace(/\.csv$/i, '');
      parseMessages(entry.text, channelId, index, stats);
    });

    if (!stats.total) return { total: 0 };

    var monthKeys = Object.keys(stats.months).sort();
    var dayKeys = Object.keys(stats.days).sort();
    var allMonths = monthRange(monthKeys[0], monthKeys[monthKeys.length - 1]);

    var busiestDay = null;
    dayKeys.forEach(function (key) {
      if (!busiestDay || stats.days[key] > busiestDay.count) {
        busiestDay = { key: key, count: stats.days[key] };
      }
    });

    var streak = 0;
    var bestStreak = 0;
    var previous = null;
    dayKeys.forEach(function (key) {
      var time = Date.parse(key + 'T00:00:00Z');
      streak = previous !== null && time - previous === DAY_MS ? streak + 1 : 1;
      previous = time;
      if (streak > bestStreak) bestStreak = streak;
    });

    var peakHour = 0;
    for (var h = 1; h < 24; h++) {
      if (stats.hours[h] > stats.hours[peakHour]) peakHour = h;
    }

    var weekdayTotals = stats.grid.map(function (row) {
      return row.reduce(function (sum, n) { return sum + n; }, 0);
    });
    var peakWeekday = 0;
    for (var w = 1; w < 7; w++) {
      if (weekdayTotals[w] > weekdayTotals[peakWeekday]) peakWeekday = w;
    }

    var servers = ranked(stats.servers);
    var channels = ranked(stats.channels, function (id) {
      var meta = stats.channelMeta[id] || {};
      return meta.label || '#' + id;
    }).map(function (row) {
      var meta = stats.channelMeta[row.key] || {};
      return {
        key: row.key,
        label: row.label,
        server: meta.server || '',
        count: row.count
      };
    });

    return {
      total: stats.total,
      attachments: stats.attachments,
      averageLength: Math.round(stats.lengthSum / stats.total),
      first: stats.first,
      last: stats.last,
      months: stats.months,
      allMonths: allMonths,
      hours: stats.hours,
      grid: stats.grid,
      busiestDay: busiestDay,
      streak: bestStreak,
      peakHour: peakHour,
      peakWeekday: peakWeekday,
      servers: servers,
      channels: channels,
      channelCount: Object.keys(stats.channels).length
    };
  }

  /* ── rendering ─────────────────────────────────────────────────── */

  var el = {};

  function buildHeadline(r) {
    var text = 'You sent <strong>' + fmt(r.total) + '</strong> messages across <strong>' +
      fmt(r.servers.length) + '</strong> ' + plural(r.servers.length, 'server') +
      ' between ' + fmtMonthLong(r.first) + ' and ' + fmtMonthLong(r.last) + '.';

    text += ' Your loudest hour is <strong>' + pad2(r.peakHour) + ':00</strong>';
    if (r.peakWeekday !== null) {
      text += ', and <strong>' + WEEKDAYS[r.peakWeekday] + '</strong> is your busiest day of the week';
    }
    text += '.';

    if (r.streak > 1) {
      text += ' Longest run of consecutive active days: <strong>' + fmt(r.streak) + '</strong>.';
    }
    return text;
  }

  function renderKpis(r) {
    el.kpiMessages.textContent = fmt(r.total);
    el.kpiMessagesNote.textContent = 'in the files you loaded';

    el.kpiServers.textContent = fmt(r.servers.length);
    el.kpiServersNote.textContent = r.servers.length ? 'top: ' + r.servers[0].key : '';

    el.kpiChannels.textContent = fmt(r.channelCount);
    el.kpiChannelsNote.textContent = r.channels.length ? 'top: ' + r.channels[0].label : '';

    el.kpiBusyDay.textContent = fmtDay(r.busiestDay.key);
    el.kpiBusyDayNote.textContent = fmt(r.busiestDay.count) + ' messages';

    el.kpiStreak.textContent = fmt(r.streak) + (r.streak === 1 ? ' day' : ' days');
    el.kpiStreakNote.textContent = 'consecutive active days';

    el.kpiHour.textContent = pad2(r.peakHour) + ':00';
    el.kpiHourNote.textContent = fmt(r.hours[r.peakHour]) + ' messages';

    el.kpiAttachments.textContent = fmt(r.attachments);
    el.kpiAttachmentsNote.textContent = 'files and images';

    el.kpiLength.textContent = fmt(r.averageLength) + ' chars';
    el.kpiLengthNote.textContent = 'average message';
  }

  function makeBarColumn(label, count, max, extraClass, fullLabel) {
    var col = document.createElement('div');
    col.className = 'bar-col';

    var bar = document.createElement('div');
    bar.className = 'bar' + (extraClass ? ' ' + extraClass : '');
    bar.style.height = count > 0 ? Math.max(2, Math.round((count / max) * 100)) + '%' : '2px';
    bar.title = (fullLabel || label) + ' — ' + fmt(count) + ' ' + plural(count, 'message');
    col.appendChild(bar);

    var caption = document.createElement('span');
    caption.className = 'bar-label' + (label ? '' : ' bar-label--dim');
    caption.textContent = label || '·';
    col.appendChild(caption);

    return col;
  }

  function renderMonths(r) {
    var keys = r.allMonths.slice(-24);
    var max = 1;
    keys.forEach(function (key) { max = Math.max(max, r.months[key] || 0); });

    el.monthChart.textContent = '';
    keys.forEach(function (key) {
      var label = MONTHS[Number(key.split('-')[1]) - 1];
      el.monthChart.appendChild(makeBarColumn(label, r.months[key] || 0, max, '', fmtMonthKey(key)));
    });

    var total = r.allMonths.length;
    var span = fmtMonthKey(r.allMonths[0]) + ' – ' + fmtMonthKey(r.allMonths[r.allMonths.length - 1]);
    el.monthsNote.textContent = (total > 24
      ? 'Most recent 24 of ' + total + ' active months'
      : total + ' ' + plural(total, 'month') + ' of history') + ' · ' + span + '.';
  }

  function renderHours(r) {
    var max = 1;
    r.hours.forEach(function (n) { max = Math.max(max, n); });

    el.hourChart.textContent = '';
    for (var h = 0; h < 24; h++) {
      var label = h % 3 === 0 ? pad2(h) : '';
      el.hourChart.appendChild(makeBarColumn(label, r.hours[h], max, h === r.peakHour ? 'bar--peak' : ''));
    }

    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (err) { tz = ''; }
    el.hoursNote.textContent = 'Messages by hour of the day, in your local time' + (tz ? ' (' + tz + ')' : '') + '.';
    el.tzName.textContent = tz || 'local';
  }

  function renderHeatmap(r) {
    var max = 0;
    r.grid.forEach(function (row) {
      row.forEach(function (n) { if (n > max) max = n; });
    });

    el.heatmap.textContent = '';
    for (var w = 0; w < 7; w++) {
      var row = document.createElement('div');
      row.className = 'heat-row';

      var label = document.createElement('span');
      label.className = 'heat-label';
      label.textContent = WEEKDAYS[w];
      row.appendChild(label);

      for (var h = 0; h < 24; h++) {
        var count = r.grid[w][h];
        var cell = document.createElement('span');
        cell.className = 'heat-cell';
        if (count > 0 && max > 0) {
          var ratio = count / max;
          cell.dataset.level = ratio > 0.75 ? '4' : ratio > 0.5 ? '3' : ratio > 0.25 ? '2' : '1';
        }
        cell.title = WEEKDAYS[w] + ' ' + pad2(h) + ':00 — ' + fmt(count) + ' ' + plural(count, 'message');
        row.appendChild(cell);
      }
      el.heatmap.appendChild(row);
    }

    var axis = document.createElement('div');
    axis.className = 'heat-row heat-row--labels';
    var spacer = document.createElement('span');
    spacer.className = 'heat-label';
    axis.appendChild(spacer);
    for (var hour = 0; hour < 24; hour++) {
      var tick = document.createElement('span');
      tick.className = 'heat-hour';
      tick.textContent = hour % 3 === 0 ? pad2(hour) : '';
      axis.appendChild(tick);
    }
    el.heatmap.appendChild(axis);
  }

  function renderRanked(listEl, rows, limit) {
    var max = rows.length ? rows[0].count : 1;
    listEl.textContent = '';

    rows.slice(0, limit).forEach(function (row) {
      var item = document.createElement('li');
      item.className = 'rank-row';

      var name = document.createElement('span');
      name.className = 'rank-name';
      name.textContent = row.server && row.label !== 'Direct message'
        ? row.label + ' · ' + row.server
        : row.label;

      var count = document.createElement('span');
      count.className = 'rank-count';
      count.textContent = fmt(row.count);

      var track = document.createElement('span');
      track.className = 'rank-track';
      var fill = document.createElement('span');
      fill.className = 'rank-fill';
      fill.style.width = Math.max(3, Math.round((row.count / max) * 100)) + '%';
      track.appendChild(fill);

      item.appendChild(name);
      item.appendChild(count);
      item.appendChild(track);
      listEl.appendChild(item);
    });
  }

  function render(result) {
    el.headline.innerHTML = buildHeadline(result);
    renderKpis(result);
    renderMonths(result);
    renderHours(result);
    renderHeatmap(result);
    renderRanked(el.serverList, result.servers.map(function (row) {
      return { label: row.key, server: '', count: row.count };
    }), 8);
    renderRanked(el.channelList, result.channels, 8);

    el.results.hidden = false;
    el.resultsHeading.focus();
  }

  /* ── status ────────────────────────────────────────────────────── */

  function setStatus(message, kind) {
    el.status.textContent = message;
    el.status.className = 'status' + (kind ? ' is-' + kind : '');
  }

  /* ── sample data ───────────────────────────────────────────────── */

  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = seed + 0x6d2b79f5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function utcStamp(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
      'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) +
      '.000000+00:00';
  }

  function csvCell(value) {
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  function sampleEntries() {
    var rnd = mulberry32(9150213);
    var channels = [
      { id: '914000000000000101', guildId: '914000000000000001', guild: 'The Hideout', name: 'general', weight: 4 },
      { id: '914000000000000102', guildId: '914000000000000001', guild: 'The Hideout', name: 'dev-talk', weight: 3 },
      { id: '914000000000000201', guildId: '914000000000000002', guild: 'Late Night Crew', name: 'music', weight: 2 },
      { id: '914000000000000301', guildId: '914000000000000003', guild: 'DMC Speedruns', name: 'runs', weight: 2 },
      { id: '914000000000000401', guildId: '', guild: '', name: '', weight: 1 }
    ];

    var phrases = [
      'on my way', 'anyone up for a run?', 'that was clean', 'lol',
      'I\'ll be on after 9', 'new PB, 41:12', '"we go again" — me, every night',
      'brb, coffee', 'who is playing tonight?', 'gg', 'queue up', 'sent the link',
      'no way that worked', 'one more game, then sleep', 'ok, two more',
      'check the pinned message, it has the rules', 'that boss is unfair',
      'streaming in 10', 'nice, thanks!', 'I fixed the build, pull latest'
    ];

    var pool = [];
    channels.forEach(function (channel) {
      for (var i = 0; i < channel.weight * 26; i++) pool.push(channel);
    });

    var start = Date.UTC(2025, 1, 3);
    var end = Date.UTC(2026, 10, 26);
    var span = Math.floor((end - start) / DAY_MS);
    var activeDays = [];
    var messages = Object.create(null);
    var id = 100000000000000000;

    for (var d = 0; d < span; d++) {
      if (rnd() < 0.36) activeDays.push(d);
    }

    for (var n = 0; n < 900; n++) {
      var channel = pool[Math.floor(rnd() * pool.length)];
      var day = activeDays[Math.floor(rnd() * activeDays.length)];
      var hour = rnd() < 0.62
        ? 18 + Math.floor(rnd() * 6)
        : 8 + Math.floor(rnd() * 10);
      var time = start + day * DAY_MS + hour * 3600000 + Math.floor(rnd() * 3600000);

      var withAttachment = rnd() < 0.06;
      var body = withAttachment ? '' : phrases[Math.floor(rnd() * phrases.length)];
      var attachment = withAttachment ? 'https://cdn.discordapp.com/attachments/914000000000000101/clip.mp4' : '';

      (messages[channel.id] = messages[channel.id] || []).push({
        id: String(id++),
        time: time,
        body: body,
        attachment: attachment
      });
    }

    var entries = [];
    var indexLines = ['ID,ChannelID,GuildID,ChannelName,GuildName'];

    channels.forEach(function (channel) {
      indexLines.push([channel.id, channel.id, channel.guildId, channel.name, channel.guild]
        .map(csvCell).join(','));
    });

    entries.push({ name: 'index.csv', text: indexLines.join('\n') });

    channels.forEach(function (channel) {
      var rows = (messages[channel.id] || []).sort(function (a, b) { return a.time - b.time; });
      if (!rows.length) return;
      var lines = ['ID,Timestamp,Contents,Attachments'];
      rows.forEach(function (message) {
        lines.push([
          message.id,
          utcStamp(message.time),
          message.body,
          message.attachment
        ].map(csvCell).join(','));
      });
      entries.push({ name: 'c' + channel.id + '.csv', text: lines.join('\n') });
    });

    return entries;
  }

  /* ── loading files ─────────────────────────────────────────────── */

  function show(entries, sourceLabel) {
    var result = analyze(entries);
    if (!result.total) {
      setStatus('Those files did not contain any messages with timestamps.', 'error');
      return;
    }
    render(result);
    setStatus('Read ' + fmt(result.total) + ' messages from ' + sourceLabel + ' — all in this tab.', 'ok');
  }

  function handleFiles(files) {
    var csvs = files.filter(function (file) { return /\.csv$/i.test(file.name); });
    if (!csvs.length) {
      setStatus('No CSV files there — pick the messages folder from your Discord export.', 'error');
      return;
    }

    setStatus('Reading ' + csvs.length + ' ' + plural(csvs.length, 'file') + '…', 'busy');

    Promise.all(csvs.map(function (file) {
      return file.text().then(function (text) { return { name: file.name, text: text }; });
    })).then(function (entries) {
      show(entries, csvs.length + ' ' + plural(csvs.length, 'file'));
    }).catch(function (err) {
      setStatus('Could not read those files: ' + (err && err.message ? err.message : err), 'error');
    });
  }

  /* Walk dropped folders so "drop the messages folder" works as expected. */
  function readEntry(entry, out) {
    return new Promise(function (resolve) {
      if (entry.isFile) {
        entry.file(function (file) { out.push(file); resolve(); }, resolve);
      } else if (entry.isDirectory) {
        var reader = entry.createReader();
        var found = [];
        var next = function () {
          reader.readEntries(function (batch) {
            if (!batch.length) {
              Promise.all(found.map(function (child) { return readEntry(child, out); })).then(resolve);
              return;
            }
            found = found.concat(Array.prototype.slice.call(batch));
            next();
          }, resolve);
        };
        next();
      } else {
        resolve();
      }
    });
  }

  /* ── wiring ────────────────────────────────────────────────────── */

  function init() {
    el = {
      results: document.getElementById('results'),
      resultsHeading: document.getElementById('resultsHeading'),
      headline: document.getElementById('headline'),
      kpiMessages: document.getElementById('kpiMessages'),
      kpiMessagesNote: document.getElementById('kpiMessagesNote'),
      kpiServers: document.getElementById('kpiServers'),
      kpiServersNote: document.getElementById('kpiServersNote'),
      kpiChannels: document.getElementById('kpiChannels'),
      kpiChannelsNote: document.getElementById('kpiChannelsNote'),
      kpiBusyDay: document.getElementById('kpiBusyDay'),
      kpiBusyDayNote: document.getElementById('kpiBusyDayNote'),
      kpiStreak: document.getElementById('kpiStreak'),
      kpiStreakNote: document.getElementById('kpiStreakNote'),
      kpiHour: document.getElementById('kpiHour'),
      kpiHourNote: document.getElementById('kpiHourNote'),
      kpiAttachments: document.getElementById('kpiAttachments'),
      kpiAttachmentsNote: document.getElementById('kpiAttachmentsNote'),
      kpiLength: document.getElementById('kpiLength'),
      kpiLengthNote: document.getElementById('kpiLengthNote'),
      monthsNote: document.getElementById('monthsNote'),
      monthChart: document.getElementById('monthChart'),
      hourChart: document.getElementById('hourChart'),
      hoursNote: document.getElementById('hoursNote'),
      heatmap: document.getElementById('heatmap'),
      serverList: document.getElementById('serverList'),
      channelList: document.getElementById('channelList'),
      tzName: document.getElementById('tzName'),
      status: document.getElementById('status'),
      dropzone: document.getElementById('dropzone'),
      folderInput: document.getElementById('folderInput'),
      fileInput: document.getElementById('fileInput')
    };

    document.getElementById('pickFolder').addEventListener('click', function () {
      el.folderInput.click();
    });
    document.getElementById('pickFiles').addEventListener('click', function () {
      el.fileInput.click();
    });
    document.getElementById('loadSample').addEventListener('click', function () {
      setStatus('Building sample data…', 'busy');
      var entries = sampleEntries();
      show(entries, entries.length + ' sample files');
    });

    el.folderInput.addEventListener('change', function () {
      handleFiles(Array.prototype.slice.call(el.folderInput.files));
      el.folderInput.value = '';
    });
    el.fileInput.addEventListener('change', function () {
      handleFiles(Array.prototype.slice.call(el.fileInput.files));
      el.fileInput.value = '';
    });

    el.dropzone.addEventListener('click', function () {
      el.fileInput.click();
    });
    el.dropzone.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        el.fileInput.click();
      }
    });

    ['dragenter', 'dragover'].forEach(function (name) {
      el.dropzone.addEventListener(name, function (event) {
        event.preventDefault();
        el.dropzone.classList.add('is-over');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      el.dropzone.addEventListener(name, function () {
        el.dropzone.classList.remove('is-over');
      });
    });

    el.dropzone.addEventListener('drop', function (event) {
      event.preventDefault();
      el.dropzone.classList.remove('is-over');

      var transfer = event.dataTransfer;
      var items = transfer && transfer.items ? Array.prototype.slice.call(transfer.items) : [];
      var entries = items
        .map(function (item) { return item.webkitGetAsEntry && item.webkitGetAsEntry(); })
        .filter(Boolean);

      if (entries.length) {
        var files = [];
        Promise.all(entries.map(function (entry) { return readEntry(entry, files); }))
          .then(function () { handleFiles(files); });
        return;
      }
      if (transfer && transfer.files && transfer.files.length) {
        handleFiles(Array.prototype.slice.call(transfer.files));
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
