// BotArena UI — five screens, all driven by the real duel engine.
// No network, no storage, no tracking. A duel is computed in full when
// it starts; playback only reveals it order by order.
(function () {
  'use strict';

  var Engine = window.BotArena.Engine;
  var BOTS = window.BotArena.BOTS;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function fmtBid(bid) { return bid === null || bid === undefined ? 'pass' : String(bid); }

  // ---- shared state ----
  var currentDuel = null; // last duel computed (arena or replay), for export
  var customBot = null;   // the tunable bot from the developer page

  // ---- tabs ----
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('#tabs button'));
  function showScreen(name) {
    tabButtons.forEach(function (b) { b.classList.toggle('active', b.dataset.screen === name); });
    Array.prototype.forEach.call(document.querySelectorAll('section.screen'), function (s) {
      s.classList.toggle('active', s.id === 'screen-' + name);
    });
  }
  tabButtons.forEach(function (b) {
    b.addEventListener('click', function () { showScreen(b.dataset.screen); });
  });

  // ---- bot pickers ----
  function botLabel(bot) { return bot.name + ' ' + bot.version; }
  function botKey(bot) { return bot.name + '|' + bot.version; }
  function fillPicker(select, selectedKey) {
    select.innerHTML = '';
    BOTS.forEach(function (bot) {
      var opt = document.createElement('option');
      opt.value = botKey(bot);
      opt.textContent = botLabel(bot) + ' — ' + bot.description;
      select.appendChild(opt);
    });
    if (selectedKey) select.value = selectedKey;
  }
  function selectedBot(select) {
    var parts = (select.value || '').split('|');
    return window.BotArena.botByName(parts[0], parts[1]) || BOTS[0];
  }
  fillPicker($('arena-bot-a'), 'Sprint|v1');
  fillPicker($('arena-bot-b'), 'Marge|v1');
  fillPicker($('replay-bot-a'), 'Sprint|v1');
  fillPicker($('replay-bot-b'), 'Marge|v1');

  // Map a row's seat bids to bot A / bot B bids. In leg 1 seat 0 is bot A;
  // in leg 2 the seats are swapped, so seat 0 is bot B.
  function rowView(log, row) {
    var swap = row.leg === 2;
    return {
      bidA: swap ? row.bid1 : row.bid0,
      bidB: swap ? row.bid0 : row.bid1,
      validA: swap ? row.valid1 : row.valid0,
      validB: swap ? row.valid0 : row.valid1,
      winnerName: row.winnerName,
    };
  }

  // Totals and capacity left for bot A / bot B after the first `shown`
  // rows of a duel log (rows are in play order: leg 1 then leg 2).
  function totalsAfter(log, shown) {
    var totalA = 0, totalB = 0, spentA = 0, spentB = 0;
    var all = allRows(log);
    for (var i = 0; i < Math.min(shown, all.length); i++) {
      var row = all[i];
      if (row.winner === null) continue;
      // Winner in seat 0 of leg 1 is bot A; in leg 2 it is bot B.
      var winnerIsA = (row.leg === 1 && row.winner === 0) || (row.leg === 2 && row.winner === 1);
      if (winnerIsA) { totalA += row.earned; spentA += row.size; }
      else { totalB += row.earned; spentB += row.size; }
    }
    return {
      totalA: totalA, totalB: totalB,
      capA: Engine.START_CAPACITY - spentA,
      capB: Engine.START_CAPACITY - spentB,
    };
  }
  function allRows(log) {
    var rows = [];
    log.legs.forEach(function (leg) { leg.rows.forEach(function (r) { rows.push(r); }); });
    return rows;
  }

  function renderRows(tbody, log, shown, highlightIndex) {
    tbody.innerHTML = '';
    var rows = allRows(log);
    for (var i = 0; i < Math.min(shown, rows.length); i++) {
      var row = rows[i];
      var view = rowView(log, row);
      var tr = document.createElement('tr');
      if (i === highlightIndex) tr.className = 'current';
      if (row.winner !== null) tr.classList.add(row.winner === 0 ? 'win-a' : 'win-b');
      var cells = [
        'L' + row.leg, String(row.orderIndex + 1), String(row.size),
        String(row.ceiling), String(row.cost),
        fmtBid(view.bidA) + (view.validA ? '' : ' ✗'),
        fmtBid(view.bidB) + (view.validB ? '' : ' ✗'),
        row.winnerName || '—', row.winReason,
      ];
      cells.forEach(function (text, ci) {
        var td = el('td', ci >= 2 && ci <= 6 ? 'num' : null, text);
        if (ci === 7) td.className = 'winner-cell';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
  }

  // ---- 1. ARENA ----
  var arenaLog = null;
  var arenaStep = 0;
  var arenaTimer = null;

  function arenaRender() {
    if (!arenaLog) return;
    var rows = allRows(arenaLog);
    $('arena-seed-big').textContent = arenaLog.seed;
    $('arena-hash-big').textContent = '#' + arenaLog.hash;
    $('arena-th-a').textContent = 'Bid ' + arenaLog.botA;
    $('arena-th-b').textContent = 'Bid ' + arenaLog.botB;
    $('arena-name-a').textContent = arenaLog.botA + ' (seat 0 · leg 1)';
    $('arena-name-b').textContent = arenaLog.botB + ' (seat 1 · leg 1)';
    var totals = totalsAfter(arenaLog, arenaStep);
    $('arena-score-a').textContent = totals.totalA;
    $('arena-score-b').textContent = totals.totalB;
    $('arena-cap-a').textContent = totals.capA;
    $('arena-cap-b').textContent = totals.capB;
    $('arena-progress-text').textContent = 'Order ' + arenaStep + ' / ' + rows.length;
    $('arena-progress-bar').style.width = (arenaStep / rows.length * 100) + '%';
    $('arena-card-a').classList.toggle('winner', arenaStep === rows.length && arenaLog.winner === arenaLog.botA);
    $('arena-card-b').classList.toggle('winner', arenaStep === rows.length && arenaLog.winner === arenaLog.botB);
    renderRows($('arena-rows'), arenaLog, arenaStep, arenaStep > 0 ? arenaStep - 1 : -1);
    var result = $('arena-result');
    if (arenaStep === rows.length) {
      result.style.display = '';
      result.classList.toggle('draw', arenaLog.draw);
      result.textContent = arenaLog.draw
        ? 'Draw — ' + arenaLog.totalA + ' : ' + arenaLog.totalB
        : arenaLog.winner + ' wins the duel — ' + arenaLog.totalA + ' : ' + arenaLog.totalB;
    } else {
      result.style.display = 'none';
    }
    $('arena-back').disabled = arenaStep <= 0;
    $('arena-fwd').disabled = arenaStep >= rows.length;
    $('arena-play').disabled = arenaStep >= rows.length;
  }
  function arenaStopTimer() {
    if (arenaTimer) { clearInterval(arenaTimer); arenaTimer = null; }
  }
  function arenaStart() {
    var botA = selectedBot($('arena-bot-a'));
    var botB = selectedBot($('arena-bot-b'));
    var seed = $('arena-seed').value.trim() || 'arena-2026';
    arenaStopTimer();
    arenaLog = Engine.simulateDuel(botA, botB, seed);
    currentDuel = arenaLog;
    arenaStep = 0;
    $('arena-empty').style.display = 'none';
    $('arena-live').style.display = '';
    arenaRender();
  }
  $('arena-start').addEventListener('click', arenaStart);
  $('arena-play').addEventListener('click', function () {
    if (!arenaLog || arenaTimer) return;
    arenaTimer = setInterval(function () {
      var rows = allRows(arenaLog);
      if (arenaStep >= rows.length) { arenaStopTimer(); return; }
      arenaStep++;
      arenaRender();
      if (arenaStep >= rows.length) arenaStopTimer();
    }, 130);
  });
  $('arena-pause').addEventListener('click', arenaStopTimer);
  $('arena-back').addEventListener('click', function () {
    arenaStopTimer();
    if (arenaStep > 0) { arenaStep--; arenaRender(); }
  });
  $('arena-fwd').addEventListener('click', function () {
    arenaStopTimer();
    if (arenaLog && arenaStep < allRows(arenaLog).length) { arenaStep++; arenaRender(); }
  });
  $('arena-all').addEventListener('click', function () {
    arenaStopTimer();
    if (arenaLog) { arenaStep = allRows(arenaLog).length; arenaRender(); }
  });

  // ---- 2. REPLAY ----
  var replayLog = null;
  var replayStep = 0;

  function replayRender() {
    if (!replayLog) return;
    var rows = allRows(replayLog);
    $('replay-seed-big').textContent = replayLog.seed;
    $('replay-hash-big').textContent = '#' + replayLog.hash;
    $('replay-th-a').textContent = 'Bid ' + replayLog.botA;
    $('replay-th-b').textContent = 'Bid ' + replayLog.botB;
    $('replay-name-a').textContent = replayLog.botA;
    $('replay-name-b').textContent = replayLog.botB;
    var totals = totalsAfter(replayLog, replayStep);
    $('replay-score-a').textContent = totals.totalA;
    $('replay-score-b').textContent = totals.totalB;
    $('replay-cap-a').textContent = totals.capA;
    $('replay-cap-b').textContent = totals.capB;
    var legTotals = replayLegTotals(replayStep);
    $('replay-leg-a').textContent = legTotals.a;
    $('replay-leg-b').textContent = legTotals.b;
    $('replay-progress-text').textContent = 'Order ' + replayStep + ' / ' + rows.length;
    $('replay-slider').value = replayStep;
    renderRows($('replay-rows'), replayLog, replayStep, replayStep > 0 ? replayStep - 1 : -1);
    var explain = $('replay-explain');
    if (replayStep === 0) {
      explain.textContent = 'Duel loaded: ' + replayLog.botA + ' vs ' + replayLog.botB + ', seed "' + replayLog.seed + '", 30 orders played twice with the seats swapped. Step forward to watch order 1.';
    } else {
      var row = rows[replayStep - 1];
      explain.textContent = Engine.describeRow(row, row.leg === 1 ? replayLog.botA : replayLog.botB, row.leg === 1 ? replayLog.botB : replayLog.botA)
        + ' Score after this order: ' + replayLog.botA + ' ' + totals.totalA + ' — ' + totals.totalB + ' ' + replayLog.botB + '.';
    }
    $('replay-back').disabled = replayStep <= 0;
    $('replay-fwd').disabled = replayStep >= rows.length;
  }
  function replayLegTotals(step) {
    // Per-leg running totals at the current step, for the scoreboard.
    var a = 0, b = 0;
    var rows = allRows(replayLog);
    for (var i = 0; i < Math.min(step, rows.length); i++) {
      var row = rows[i];
      if (row.winner === null) continue;
      if (row.leg === 1) { if (row.winner === 0) a += row.earned; else b += row.earned; }
      else { if (row.winner === 1) a += row.earned; else b += row.earned; }
    }
    return { a: a, b: b };
  }
  function replayLoad(botA, botB, seed) {
    replayLog = Engine.simulateDuel(botA, botB, seed);
    currentDuel = replayLog;
    replayStep = 0;
    $('replay-empty').style.display = 'none';
    $('replay-live').style.display = '';
    replayRender();
  }
  function loadReplayIntoUI(log) {
    replayLog = log;
    currentDuel = log;
    replayStep = 0;
    $('replay-bot-a').value = log.botA + '|' + (window.BotArena.botByName(log.botA) || { version: 'v1' }).version;
    $('replay-bot-b').value = log.botB + '|' + (window.BotArena.botByName(log.botB) || { version: 'v1' }).version;
    $('replay-seed').value = log.seed;
    $('replay-empty').style.display = 'none';
    $('replay-live').style.display = '';
    replayRender();
  }
  $('replay-load').addEventListener('click', function () {
    replayLoad(selectedBot($('replay-bot-a')), selectedBot($('replay-bot-b')), $('replay-seed').value.trim() || 'arena-2026');
  });
  $('replay-load-last').addEventListener('click', function () {
    var log = arenaLog || currentDuel;
    if (!log) { $('replay-empty').textContent = 'No arena duel yet — start one first.'; return; }
    loadReplayIntoUI(log);
    showScreen('replay');
  });
  $('replay-back').addEventListener('click', function () {
    if (replayStep > 0) { replayStep--; replayRender(); }
  });
  $('replay-fwd').addEventListener('click', function () {
    if (replayLog && replayStep < allRows(replayLog).length) { replayStep++; replayRender(); }
  });
  $('replay-slider').addEventListener('input', function () {
    replayStep = Number($('replay-slider').value) || 0;
    replayRender();
  });

  // ---- 3. LEADERBOARD ----
  var LEAGUE_SEEDS = ['league-1', 'league-2', 'league-3'];
  $('league-run').addEventListener('click', function () {
    var refs = window.BotArena.referenceBots();
    var stats = {};
    refs.forEach(function (b) {
      stats[b.name] = { name: b.name, w: 0, d: 0, l: 0, scoreSum: 0, duels: 0 };
    });
    var h2h = {};
    function key(a, b) { return a + ' vs ' + b; }
    refs.forEach(function (a) {
      refs.forEach(function (b) {
        if (a !== b) h2h[key(a.name, b.name)] = { w: 0, d: 0, l: 0 };
      });
    });
    for (var i = 0; i < refs.length; i++) {
      for (var j = i + 1; j < refs.length; j++) {
        var A = refs[i], B = refs[j];
        LEAGUE_SEEDS.forEach(function (seed) {
          var log = Engine.simulateDuel(A, B, seed);
          var sa = stats[A.name], sb = stats[B.name];
          sa.scoreSum += log.totalA; sb.scoreSum += log.totalB;
          sa.duels++; sb.duels++;
          if (log.draw) { sa.d++; sb.d++; h2h[key(A.name, B.name)].d++; h2h[key(B.name, A.name)].d++; }
          else if (log.winner === A.name) { sa.w++; sb.l++; h2h[key(A.name, B.name)].w++; h2h[key(B.name, A.name)].l++; }
          else { sb.w++; sa.l++; h2h[key(B.name, A.name)].w++; h2h[key(A.name, B.name)].l++; }
        });
      }
    }
    var rows = Object.keys(stats).map(function (k) { return stats[k]; });
    rows.forEach(function (r) {
      r.pts = r.w * 3 + r.d;
      r.avg = r.duels ? (r.scoreSum / r.duels) : 0;
    });
    rows.sort(function (x, y) { return y.pts - x.pts || y.avg - x.avg; });
    var tbody = $('league-rows');
    tbody.innerHTML = '';
    rows.forEach(function (r, idx) {
      var tr = document.createElement('tr');
      [String(idx + 1), r.name, String(r.w), String(r.d), String(r.l), String(r.pts), r.avg.toFixed(1)].forEach(function (t, ci) {
        tr.appendChild(el('td', ci >= 2 ? 'num' : null, t));
      });
      tbody.appendChild(tr);
    });
    var matrix = $('league-matrix');
    matrix.innerHTML = '';
    var table = document.createElement('table');
    var head = document.createElement('tr');
    head.appendChild(el('th', null, ''));
    refs.forEach(function (b) { head.appendChild(el('th', 'num', b.name)); });
    table.appendChild(head);
    refs.forEach(function (a) {
      var tr = document.createElement('tr');
      tr.appendChild(el('th', null, a.name));
      refs.forEach(function (b) {
        if (a === b) { tr.appendChild(el('td', 'num', '—')); return; }
        var h = h2h[key(a.name, b.name)];
        tr.appendChild(el('td', 'num', h.w + '–' + h.d + '–' + h.l));
      });
      table.appendChild(tr);
    });
    matrix.appendChild(table);
    $('league-status').textContent = 'Round-robin complete: ' + (refs.length * (refs.length - 1) / 2 * LEAGUE_SEEDS.length) + ' duels on seeds ' + LEAGUE_SEEDS.join(', ') + '.';
  });

  // ---- 4. VERSION COMPARISON ----
  var VER_SEEDS = ['v-1', 'v-2', 'v-3'];
  function selectedOpponents() {
    var sel = $('ver-opponents');
    var out = [];
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].selected) out.push(sel.options[i].value);
    }
    return out;
  }
  $('ver-run').addEventListener('click', function () {
    var xp = $('ver-x').value.split('|');
    var yp = $('ver-y').value.split('|');
    var botX = window.BotArena.botByName(xp[0], xp[1]);
    var botY = window.BotArena.botByName(yp[0], yp[1]);
    var opponents = selectedOpponents().map(function (name) { return window.BotArena.botByName(name); }).filter(Boolean);
    if (!botX || !botY || opponents.length === 0) return;
    var winsX = 0, winsY = 0, drawsX = 0, drawsY = 0, scoreX = 0, scoreY = 0, duels = 0;
    var changed = [];
    opponents.forEach(function (opp) {
      VER_SEEDS.forEach(function (seed) {
        var logX = Engine.simulateDuel(botX, opp, seed);
        var logY = Engine.simulateDuel(botY, opp, seed);
        duels++;
        scoreX += logX.totalA; scoreY += logY.totalA;
        if (logX.draw) drawsX++; else if (logX.winner === botX.name) winsX++;
        if (logY.draw) drawsY++; else if (logY.winner === botY.name) winsY++;
        var rowsX = allRows(logX), rowsY = allRows(logY);
        for (var i = 0; i < rowsX.length; i++) {
          var rx = rowsX[i], ry = rowsY[i];
          // Outcome from the version bot's perspective (it is bot A in both duels).
          var outX = rx.winner === null ? 'nobody' : ((rx.leg === 1 && rx.winner === 0) || (rx.leg === 2 && rx.winner === 1)) ? 'won' : 'lost';
          var outY = ry.winner === null ? 'nobody' : ((ry.leg === 1 && ry.winner === 0) || (ry.leg === 2 && ry.winner === 1)) ? 'won' : 'lost';
          if (outX !== outY) {
            changed.push({
              opp: opp.name, seed: seed, leg: rx.leg, order: rx.orderIndex + 1,
              size: rx.size, ceiling: rx.ceiling,
              bidX: rx.leg === 1 ? rx.bid0 : rx.bid1,
              bidY: ry.leg === 1 ? ry.bid0 : ry.bid1,
              outX: outX, outY: outY,
            });
          }
        }
      });
    });
    $('ver-empty').style.display = 'none';
    $('ver-live').style.display = '';
    var xLabel = botX.name + ' ' + botX.version;
    var yLabel = botY.name + ' ' + botY.version;
    $('ver-summary').innerHTML = '';
    var lines = [
      xLabel + ' vs ' + opponents.map(function (o) { return o.name; }).join(', ') + ': ' + winsX + ' wins, ' + drawsX + ' draws, ' + (duels - winsX - drawsX) + ' losses, ' + scoreX + ' total points.',
      yLabel + ' vs the same opponents and seeds: ' + winsY + ' wins, ' + drawsY + ' draws, ' + (duels - winsY - drawsY) + ' losses, ' + scoreY + ' total points.',
      'Difference: ' + (scoreX - scoreY >= 0 ? '+' : '') + (scoreX - scoreY) + ' points and ' + (winsX - winsY >= 0 ? '+' : '') + (winsX - winsY) + ' wins for ' + xLabel + '. ' + changed.length + ' order' + (changed.length === 1 ? '' : 's') + ' changed outcome.',
    ];
    lines.forEach(function (t) { $('ver-summary').appendChild(el('p', null, t)); });
    var tbody = $('ver-rows');
    tbody.innerHTML = '';
    if (changed.length === 0) {
      var tr = document.createElement('tr');
      var td = el('td', 'muted', 'No order changed outcome — the two versions played identically on these seeds.');
      td.colSpan = 10;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    changed.forEach(function (c) {
      var tr = document.createElement('tr');
      [c.opp, c.seed, 'L' + c.leg, String(c.order), String(c.size), String(c.ceiling),
        fmtBid(c.bidX), fmtBid(c.bidY), c.outX, c.outY].forEach(function (t, ci) {
        tr.appendChild(el('td', ci >= 4 && ci <= 7 ? 'num' : null, t));
      });
      tbody.appendChild(tr);
    });
  });

  // ---- 5. DEVELOPER ----
  function customSettings() {
    return {
      margin: Number($('custom-margin').value) || 0,
      min: Number($('custom-min').value) || 0,
    };
  }
  function refreshCustomStatus() {
    var s = customSettings();
    $('custom-margin-val').textContent = s.margin + '%';
    $('custom-min-val').textContent = s.min;
    $('custom-status').textContent = 'The custom bot bids cost + ' + s.margin + '% of the room between cost and ceiling, and passes when the room is under ' + s.min + ' points.';
  }
  $('custom-margin').addEventListener('input', refreshCustomStatus);
  $('custom-min').addEventListener('input', refreshCustomStatus);
  refreshCustomStatus();

  function useCustomAs(which) {
    var s = customSettings();
    customBot = window.BotArena.makeCustomBot(s.margin, s.min);
    var existing = window.BotArena.botByName(customBot.name);
    if (!existing) {
      BOTS.push(customBot);
      fillPicker($('arena-bot-a'), $('arena-bot-a').value);
      fillPicker($('arena-bot-b'), $('arena-bot-b').value);
      fillPicker($('replay-bot-a'), $('replay-bot-a').value);
      fillPicker($('replay-bot-b'), $('replay-bot-b').value);
    }
    var select = which === 'a' ? $('arena-bot-a') : $('arena-bot-b');
    select.value = botKey(customBot);
    showScreen('arena');
  }
  $('custom-use-a').addEventListener('click', function () { useCustomAs('a'); });
  $('custom-use-b').addEventListener('click', function () { useCustomAs('b'); });

  function exportJson() {
    if (!currentDuel) return null;
    return JSON.stringify(currentDuel, null, 2);
  }
  $('dev-export').addEventListener('click', function () {
    var json = exportJson();
    if (!json) { $('dev-export-text').value = 'No duel loaded yet. Start one in the Arena first.'; return; }
    $('dev-export-text').value = json;
    var blob = new Blob([json], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-duel-' + currentDuel.seed + '-' + currentDuel.hash + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('dev-copy').addEventListener('click', function () {
    var json = exportJson();
    if (!json) { $('dev-export-text').value = 'No duel loaded yet. Start one in the Arena first.'; return; }
    $('dev-export-text').value = json;
    $('dev-export-text').select();
    try { document.execCommand('copy'); } catch (e) { /* clipboard needs a gesture; the text is selected */ }
  });
  $('dev-import').addEventListener('click', function () {
    var status = $('dev-import-status');
    var text = $('dev-import-text').value.trim();
    if (!text) { status.textContent = 'Paste a duel log JSON first.'; return; }
    var log;
    try { log = JSON.parse(text); } catch (e) { status.textContent = 'Not valid JSON: ' + e.message; return; }
    if (!log || typeof log.seed !== 'string' || !Array.isArray(log.legs) || log.legs.length !== 2) {
      status.textContent = 'That JSON is not a BotArena duel log (needs seed and two legs).';
      return;
    }
    var check = JSON.parse(JSON.stringify(log));
    delete check.hash;
    var recomputed = Engine.hash64(Engine.stableStringify(check));
    if (log.hash && recomputed !== log.hash) {
      status.textContent = 'Warning: the log hash does not match its contents — loading it anyway.';
    } else {
      status.textContent = 'Imported. Hash verified.';
    }
    loadReplayIntoUI(log);
    showScreen('replay');
  });

  // ---- deep links for screenshots: ?shot=arena|replay|leaderboard|versions ----
  function applyShot() {
    var params = new URLSearchParams(window.location.search);
    var shot = params.get('shot');
    if (!shot) return;
    if (shot === 'arena') {
      $('arena-bot-a').value = 'Sprint|v1';
      $('arena-bot-b').value = 'Marge|v1';
      $('arena-seed').value = 'arena-2026';
      arenaStart();
      arenaStep = 18;
      arenaRender();
      showScreen('arena');
    } else if (shot === 'replay') {
      replayLoad(window.BotArena.botByName('Sprint', 'v1'), window.BotArena.botByName('Marge', 'v1'), 'arena-2026');
      replayStep = 12;
      replayRender();
      showScreen('replay');
    } else if (shot === 'leaderboard') {
      showScreen('leaderboard');
      $('league-run').click();
    } else if (shot === 'versions') {
      showScreen('versions');
      $('ver-run').click();
    }
  }
  applyShot();

  // Expose a little for debugging and for the screenshot harness.
  window.BotArenaApp = {
    simulateDuel: Engine.simulateDuel,
    currentDuel: function () { return currentDuel; },
  };
})();
