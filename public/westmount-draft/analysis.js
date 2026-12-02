/* Season analysis tab of the Westmount draft room: fetches live league stats and draws everything. */
(function () {
  'use strict';
  const A = window.WestmountAnalysis;
  const API = 'https://westmounthockey.com/api/hockey';
  const CACHE_KEY = 'westmount-analysis-last-v1';
  const $ = id => document.getElementById('sa-' + id);
  if (!$('standings')) return;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d));
  const sign = v => (v > 0 ? '+' + v : String(v));
  const color = team => A.TEAM_COLORS[team] || '#94a3b8';
  const logoUrl = url => url || '';
  const grade = s => (s == null ? '–' : s >= 10 ? 'A' : s >= 4 ? 'B' : s >= -2 ? 'C' : s >= -8 ? 'D' : 'F');
  const tip = $('tooltip');
  let R = null, logos = {}, focusTeam = null, started = false;
  const tableState = { key: 'pick', dir: 1 };

  // Heat scale for points per game: deep blue → cyan → green → gold → hot pink.
  const heat = d3ish([0.2, 2], ['#e4eef4', '#1f5f86']);
  const heatInk = v => (v != null && v > 1.05 ? '#fff' : '#203747');
  function d3ish(domain, range) {
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    return v => {
      if (v == null) return '#eef1f2';
      const x = Math.max(domain[0], Math.min(domain[domain.length - 1], v));
      let i = 0; while (i < domain.length - 2 && x > domain[i + 1]) i++;
      const t = (x - domain[i]) / (domain[i + 1] - domain[i]), a = hex(range[i]), b = hex(range[i + 1]);
      return '#' + a.map((c, k) => Math.round(c + (b[k] - c) * t).toString(16).padStart(2, '0')).join('');
    };
  }

  function showTip(evt, html) {
    tip.innerHTML = html; tip.hidden = false;
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + w > innerWidth - 8) x = evt.clientX - w - pad;
    if (y + h > innerHeight - 8) y = evt.clientY - h - pad;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  const playerTip = r => `<b>${esc(r.name)}</b><span>${r.pick ? `Pick ${r.pick} (R${r.round}) · ${esc(r.drafted)}` : 'Undrafted'}${r.moved ? ` → now ${esc(r.team)}` : ''}</span><br>` +
    (r.goalie ? `${r.w ?? 0}-${r.l ?? 0}-${r.t ?? 0} · ${fmt(r.gaa)} GA/game · ${r.gp} GP`
      : `${r.g}-${r.a}-${r.pts} in ${r.gp} GP · <b style="display:inline">${fmt(r.ppg)}</b> P/GP` +
        (r.ppgRank ? `<br><span>#${r.ppgRank} in P/GP · ${r.vsSlot >= 0 ? '+' : ''}${r.vsSlot} vs slot</span>` : ''));

  async function load() {
    const src = new URLSearchParams(location.search).get('src');
    const url = src && src.startsWith('/') && !src.startsWith('//') ? src : API;
    try {
      const res = await fetch(url, { cache: 'no-store', credentials: 'omit' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* storage full or blocked */ }
      return { data, live: true, at: Date.now() };
    } catch (err) {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { cached = null; }
      if (cached) return { data: cached.data, live: false, at: cached.at, err };
      throw err;
    }
  }

  async function start() {
    try {
      const got = await load();
      const captains = (window.DraftEngine && window.DraftEngine.CAPTAIN_IDS) || undefined;
      R = A.analyse(got.data, PLAYERS, LOCKED_DRAFT_2026, captains);
      for (const t of got.data.teams) logos[t.name] = logoUrl(t.logo);
      renderStatus(got);
      renderAll();
    } catch (err) {
      $('status').innerHTML = '<span class="wa-chip">Couldn’t reach the league site</span>';
      $('error').hidden = false;
      $('error').textContent = 'The live stats from westmounthockey.com could not be loaded (' + err.message + '). Try again in a minute.';
    }
  }

  function renderStatus(got) {
    const when = new Date(got.at).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const thru = R.through ? new Date(R.through + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '—';
    $('status').innerHTML = `<span class="wa-chip">Stats through <b>${esc(thru)}</b></span>` +
      `<span class="wa-chip"><b>${esc(R.games ?? '—')}</b> scoresheets</span>` +
      `<span class="wa-chip">${got.live ? 'Loaded' : 'Offline copy from'} <b>${esc(when)}</b></span>` +
      `<button class="secondary wa-btn" id="sa-refresh">↻ Refresh</button>`;
    $('refresh').onclick = () => { $('status').innerHTML = '<span class="wa-chip">Refreshing…</span>'; start(); };
    if (!got.live) { $('error').hidden = false; $('error').textContent = 'Showing the last copy saved on this device; the league site did not answer.'; }
    else $('error').hidden = true;
  }

  function renderAll() {
    renderKpis(); renderStandings(); renderLegend(); renderScatter(); renderRounds();
    renderStealsBusts(); renderMoves(); renderTeamCards(); renderTableControls(); renderTable();
    renderBoard(); renderMethod();
  }

  function renderKpis() {
    const sk = R.rows.filter(r => !r.goalie);
    const top = sk.slice().sort((a, b) => b.pts - a.pts)[0];
    const steal = R.qualified.slice().sort((a, b) => b.vsSlot - a.vsSlot)[0];
    const g = R.board.goalies[0];
    const best = R.teams.slice().sort((a, b) => (b.draftScore ?? -99) - (a.draftScore ?? -99))[0];
    const k = (c, label, big, line, sub) => `<div class="wa-kpi" style="--c:${c}"><small>${label}</small><strong>${big}</strong><span>${line}</span><em>${sub}</em></div>`;
    $('kpis').innerHTML =
      k(color(top.team), 'Points leader', esc(top.pts), esc(top.name), `${esc(top.team)} · pick ${top.pick} · ${fmt(top.ppg)} P/GP`) +
      k(color(steal.team), 'Biggest steal', sign(steal.vsSlot), esc(steal.name), `Pick ${steal.pick} · #${steal.ppgRank} in P/GP`) +
      k(color(g.team), 'Stingiest goalie', fmt(g.gaa), esc(g.name), `${esc(g.team)} · ${g.w}-${g.l}-${g.t} · goals against per game`) +
      k(best.color, 'Best draft so far', esc(grade(best.draftScore)), esc(best.name), `${sign(best.draftScore)} spots above slot per pick`);
  }

  function renderStandings() {
    const max = Math.max(...R.teams.map(t => t.points), 1);
    $('standings-body').innerHTML = R.teams.map((t, i) => `
      <div class="wa-row" style="--c:${t.color}">
        <div class="wa-rank">${i + 1}</div>
        <img class="wa-logo" src="${esc(logos[t.name])}" alt="" onerror="this.style.visibility='hidden'">
        <div class="wa-tname">${esc(t.name)}<small>${t.points} pts · ${t.w}-${t.l}-${t.t} · ${esc(t.streak || '')}</small></div>
        <div class="wa-bar"><i style="width:0" data-w="${(t.points / max) * 100}"></i><b>${t.points} pts</b></div>
        <div class="wa-goals wa-gfga"><b>${t.gf}–${t.ga}</b>GF–GA</div>
        <div class="wa-goals"><b class="wa-diff ${t.diff >= 0 ? 'pos' : 'neg'}">${sign(t.diff)}</b>diff</div>
        <div class="wa-grade g-${grade(t.draftScore)}" title="Draft grade">${grade(t.draftScore)}<small>${t.draftScore == null ? '' : sign(t.draftScore)}</small></div>
      </div>`).join('');
    requestAnimationFrame(() => document.querySelectorAll('.wa-bar i').forEach(el => { el.style.width = el.dataset.w + '%'; }));
  }

  function renderLegend() {
    $('legend').innerHTML = R.teams.map(t => `<button style="--c:${t.color}" data-team="${esc(t.name)}" aria-pressed="${focusTeam === t.name}"><i></i>${esc(t.name)}</button>`).join('');
    $('legend').querySelectorAll('button').forEach(b => b.onclick = () => {
      focusTeam = focusTeam === b.dataset.team ? null : b.dataset.team; renderLegend(); renderScatter();
    });
  }

  function renderScatter() {
    const box = $('scatter');
    if (!box.clientWidth) return;
    const W = Math.max(320, box.clientWidth), H = Math.round(Math.min(460, Math.max(300, W * 0.42)));
    const m = { l: 44, r: 14, t: 14, b: 38 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    const pts = R.qualified;
    const maxPick = Math.max(...R.rows.map(r => r.pick)), maxY = Math.max(2.4, ...pts.map(r => r.ppg)) * 1.05;
    const x = p => m.l + (p / (maxPick + 1)) * iw, y = v => m.t + ih - (v / maxY) * ih;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per game by draft pick">`;
    s += '';
    for (let rd = 1; rd <= 14; rd++) {
      const x0 = x((rd - 1) * 6 + 0.5), x1 = x(rd * 6 + 0.5);
      if (rd % 2) s += `<rect x="${x0}" y="${m.t}" width="${x1 - x0}" height="${ih}" fill="#203747" opacity=".03"/>`;
      s += `<text x="${(x0 + x1) / 2}" y="${H - 20}" fill="#66737d" font-size="10" text-anchor="middle">R${rd}</text>`;
    }
    for (let v = 0; v <= maxY; v += 0.5) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#203747" stroke-opacity="${v ? .08 : .25}"/><text x="${m.l - 8}" y="${y(v) + 3}" fill="#66737d" font-size="10" text-anchor="end">${v.toFixed(1)}</text>`;
    s += `<text x="${m.l + iw / 2}" y="${H - 4}" fill="#66737d" font-size="10.5" text-anchor="middle">Overall pick →</text>`;
    s += `<text transform="translate(11 ${m.t + ih / 2}) rotate(-90)" fill="#66737d" font-size="10.5" text-anchor="middle">Points per game</text>`;
    const line = R.rounds.filter(r => r.avgPpg != null).map(r => `${x((r.round - 1) * 6 + 0.5)},${y(r.avgPpg)} ${x(r.round * 6 + 0.5)},${y(r.avgPpg)}`).join(' ');
    s += `<polyline points="${line}" fill="none" stroke="#152e42" stroke-opacity=".55" stroke-width="2"/>`;
    const maxGp = Math.max(...pts.map(r => r.gp));
    pts.slice().sort((a, b) => b.gp - a.gp).forEach(r => {
      const rad = 4 + (r.gp / maxGp) * 5, c = color(r.team), on = focusTeam && (r.team === focusTeam || r.drafted === focusTeam);
      s += `<circle class="dot${on ? ' on' : ''}" data-i="${R.rows.indexOf(r)}" cx="${x(r.pick)}" cy="${y(r.ppg)}" r="${rad}" fill="${r.moved ? 'none' : c}" stroke="${c}" stroke-width="${r.moved ? 2.5 : 1}" fill-opacity=".85"/>`;
    });
    pts.filter(r => r.ppgRank === 1 || r.vsSlot >= 45 || (r.pick <= 12 && r.vsSlot <= -30)).forEach(r => {
      s += `<text x="${x(r.pick) + 9}" y="${y(r.ppg) + 3}" fill="#203747" font-size="10.5" font-weight="600" pointer-events="none">${esc(r.name.split(' ').slice(-1)[0])}</text>`;
    });
    box.innerHTML = s + '</svg>';
    box.classList.toggle('focus', !!focusTeam);
    box.querySelectorAll('.dot').forEach(el => {
      const r = R.rows[+el.dataset.i];
      el.addEventListener('mousemove', e => showTip(e, playerTip(r)));
      el.addEventListener('mouseleave', hideTip);
    });
  }

  function renderRounds() {
    $('rounds').innerHTML = R.rounds.map(r => `<div class="wa-round" style="background:${heat(r.avgPpg)};color:${heatInk(r.avgPpg)}" title="${r.n} skaters"><small>R${r.round}</small><b>${fmt(r.avgPpg)}</b></div>`).join('');
  }

  function pcard(r) {
    const c = r.vsSlot >= 0 ? 'pos' : 'neg';
    return `<div class="wa-pcard" style="--c:${color(r.team)}" data-i="${R.rows.indexOf(r)}">
      <div class="wa-pick">#${r.pick}<small>R${r.round}</small></div>
      <div class="wa-pname">${esc(r.name)}${r.moved ? '<span class="wa-tag mv">moved</span>' : ''}<small>${esc(r.team)} · ${r.g}-${r.a}-${r.pts} in ${r.gp} GP · ${fmt(r.ppg)} P/GP</small></div>
      <div class="wa-delta ${c}">${sign(r.vsSlot)}<small>#${r.ppgRank} P/GP</small></div></div>`;
  }
  function bindTips(root) {
    root.querySelectorAll('[data-i]').forEach(el => {
      const r = R.rows[+el.dataset.i];
      el.addEventListener('mousemove', e => showTip(e, playerTip(r)));
      el.addEventListener('mouseleave', hideTip);
    });
  }
  function renderStealsBusts() {
    const q = R.qualified.slice().sort((a, b) => b.vsSlot - a.vsSlot);
    $('steals').innerHTML = q.slice(0, 6).map(pcard).join('');
    $('busts').innerHTML = q.slice(-6).reverse().map(pcard).join('');
    bindTips($('steals')); bindTips($('busts'));
  }

  function renderMoves() {
    const moved = R.rows.filter(r => r.moved);
    $('moves').innerHTML = moved.length ? moved.map(r => `<div class="wa-move" data-i="${R.rows.indexOf(r)}">
      <img src="${esc(logos[r.drafted])}" alt="" title="${esc(r.drafted)}" onerror="this.style.visibility='hidden'"><span class="arrow">→</span><img src="${esc(logos[r.team])}" alt="" title="${esc(r.team)}" onerror="this.style.visibility='hidden'">
      <span><b>${esc(r.name)}</b> · pick ${r.pick}${r.goalie ? ' · G' : ''} · ${r.gp} GP</span></div>`).join('')
      : '<p class="wa-note">Everyone is playing for the team that drafted him.</p>';
    bindTips($('moves'));
  }

  function renderTeamCards() {
    const maxP = Math.max(2.3, ...R.qualified.map(r => r.ppg));
    $('team-cards').innerHTML = R.teams.map(t => {
      const picks = t.picks.slice().sort((a, b) => a.pick - b.pick);
      const top = t.roster.filter(r => !r.goalie).sort((a, b) => b.pts - a.pts)[0];
      const bars = picks.map(r => {
        const cls = r.vsSlot == null ? 'na' : r.vsSlot >= 0 ? 'up' : 'down';
        const h = r.goalie ? 30 : Math.max(4, ((r.ppg || 0) / maxP) * 100);
        const mine = /^McAlear, Matthew$/.test(r.id) ? ' mine' : '';
        return `<div class="pb ${cls}${mine}" style="height:${h}%" data-i="${R.rows.indexOf(r)}"></div>`;
      }).join('');
      return `<article class="wa-tcard" style="--c:${t.color}">
        <div class="wa-tcard-head"><img src="${esc(logos[t.name])}" alt="" onerror="this.style.visibility='hidden'"><div><h3>${esc(t.name)}</h3><p>${t.points} pts · ${t.w}-${t.l}-${t.t} · ${t.gf}–${t.ga}</p></div><div class="wa-grade g-${grade(t.draftScore)}">${grade(t.draftScore)}</div></div>
        <div class="wa-picks">${bars}</div>
        <div class="wa-picknums">${picks.map(r => `<span>${r.pick}</span>`).join('')}</div>
        <div class="wa-tstats"><div>Top scorer<b>${top ? esc(top.name) + ' · ' + top.pts : '—'}</b></div><div>Goalie<b>${t.goalie ? esc(t.goalie.name.split(' ').slice(-1)[0]) + ' · ' + fmt(t.goalie.gaa) : '—'}</b></div><div>Picks vs slot<b class="${(t.draftScore ?? 0) >= 0 ? 'pos' : 'neg'}">${t.draftScore == null ? '—' : sign(t.draftScore)}</b></div></div>
      </article>`;
    }).join('');
    bindTips($('team-cards'));
  }

  function renderTableControls() {
    const sel = $('team-filter');
    if (sel.options.length === 1) R.teams.forEach(t => sel.add(new Option(t.name, t.name)));
    ['search', 'team-filter', 'pos-filter'].forEach(id => { $(id).oninput = renderTable; });
  }

  const COLS = [
    ['pick', 'Pick', r => r.pick, r => `<b>${r.pick}</b> <span class="wa-tag">R${r.round}</span>`, 'num'],
    ['name', 'Player', r => r.name, r => `<span class="wa-dot" style="--c:${color(r.team)}"></span><b>${esc(r.name)}</b>${r.captain ? '<span class="wa-tag c">C</span>' : ''}${r.moved ? `<span class="wa-tag mv">from ${esc(r.drafted)}</span>` : ''}`],
    ['pos', 'Pos', r => r.pos, r => esc(r.pos)],
    ['team', 'Team', r => r.team, r => esc(r.team || '—')],
    ['gp', 'GP', r => r.gp, r => r.gp, 'num'],
    ['g', 'G', r => (r.goalie ? -1 : r.g), r => (r.goalie ? '' : r.g), 'num'],
    ['a', 'A', r => (r.goalie ? -1 : r.a), r => (r.goalie ? '' : r.a), 'num'],
    ['pts', 'Pts', r => (r.goalie ? -1 : r.pts), r => (r.goalie ? '' : `<b>${r.pts}</b>`), 'num'],
    ['ppg', 'P/GP', r => (r.goalie ? -1 : r.ppg ?? -1), r => (r.goalie ? `<span class="wa-tag">${fmt(r.gaa)} GAA</span>` : `<span class="wa-heat" style="background:${heat(r.ppg)};color:${heatInk(r.ppg)}">${fmt(r.ppg)}</span>`), 'num'],
    ['vsSlot', 'vs slot', r => r.vsSlot ?? -999, r => divBar(r.vsSlot)],
    ['spark', 'Last 12 games', r => r.spark.reduce((s, x) => s + x.pts, 0), r => (r.goalie ? '' : spark(r))],
    ['ly', 'Last yr P/GP', r => r.lyPpg ?? -1, r => (r.goalie ? '—' : fmt(r.lyPpg)), 'num'],
    ['value2027', '2027', r => r.rank2027 ? -r.rank2027 : -999, r => (r.rank2027 ? `#${r.rank2027}` : r.goalie && r.rank2027 ? '' : '—'), 'num'],
  ];
  function divBar(v) {
    if (v == null) return '<span class="wa-tag">—</span>';
    const w = Math.min(50, Math.abs(v) / 60 * 50), c = v >= 0 ? '#3f8a63' : '#b45454';
    return `<div class="wa-divwrap"><div class="wa-div"><i style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${c}"></i></div><b style="color:${c}">${sign(v)}</b></div>`;
  }
  function spark(r) {
    if (!r.spark.length) return '';
    const w = 96, h = 22, bw = w / 12;
    return `<svg class="wa-spark" width="${w}" height="${h}">${r.spark.map((g, i) => {
      const bh = Math.max(2, Math.min(5, g.pts) / 5 * h);
      return `<rect x="${i * bw + 1}" y="${h - bh}" width="${bw - 2}" height="${bh}" rx="1.5" fill="${g.pts ? color(r.team) : '#d5dde1'}"><title>${esc(g.date)}: ${g.pts} pts</title></rect>`;
    }).join('')}</svg>`;
  }
  function renderTable() {
    const q = $('search').value.trim().toLowerCase(), team = $('team-filter').value, pos = $('pos-filter').value;
    const col = COLS.find(c => c[0] === tableState.key);
    const rows = R.rows.filter(r => (!q || r.name.toLowerCase().includes(q)) && (!team || r.team === team || r.drafted === team) &&
      (!pos || (pos === 'D' ? /D/.test(r.pos) : pos === 'F' ? /F|\?/.test(r.pos) : r.pos === 'G')))
      .sort((a, b) => { const x = col[2](a), y = col[2](b); return (x > y ? 1 : x < y ? -1 : a.pick - b.pick) * tableState.dir; });
    const t = $('player-table');
    t.innerHTML = `<thead><tr>${COLS.map(c => `<th data-k="${c[0]}" class="${c[4] || ''}"${c[0] === tableState.key ? ` aria-sort="${tableState.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${c[1]}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.map(r => `<tr class="${r.team === 'Yeti' ? 'yeti' : ''}" data-i="${R.rows.indexOf(r)}">${COLS.map(c => `<td class="${c[4] || ''}">${c[3](r)}</td>`).join('')}</tr>`).join('')}</tbody>`;
    t.querySelectorAll('th').forEach(th => th.onclick = () => {
      const k = th.dataset.k; tableState.dir = tableState.key === k ? -tableState.dir : (['pick', 'name', 'pos', 'team'].includes(k) ? 1 : -1); tableState.key = k; renderTable();
    });
  }

  function renderBoard() {
    const hl = $('hl-yeti').checked;
    $('goalie-board').innerHTML = R.board.goalies.slice(0, 6).map((g, i) => `<div class="wa-gcard" style="--c:${color(g.team)}" data-i="${R.rows.indexOf(g)}"><small>Goalie #${i + 1}</small><b>${fmt(g.gaa)}</b><span>${esc(g.name)}</span><em>${esc(g.team)} · ${g.w}-${g.l}-${g.t} · went pick ${g.pick ?? '—'}</em></div>`).join('');
    bindTips($('goalie-board'));
    const tiers = [['Elite'], ['First line'], ['Core'], ['Depth'], ['Late']];
    const maxV = Math.max(...R.board.skaters.map(r => r.value2027)), minV = Math.min(...R.board.skaters.map(r => r.value2027));
    $('board').innerHTML = tiers.map(([name]) => {
      const list = R.board.skaters.filter(r => r.tier === name);
      if (!list.length) return '';
      return `<div class="wa-tier"><h3>${name}<span class="wa-tag">${list.length}</span><i></i></h3><div class="wa-tier-grid">${list.map(r => {
        const tr = r.trend == null ? '<span class="wa-tag">new</span>' : r.trend > 0 ? `<span class="pos">▲ ${r.trend}</span>` : r.trend < 0 ? `<span class="neg">▼ ${-r.trend}</span>` : '<span style="color:var(--muted)">＝</span>';
        const i = R.rows.indexOf(r);
        return `<div class="wa-bcard${hl && r.team === 'Yeti' ? ' hl' : ''}" style="--c:${color(r.team)}"${i >= 0 ? ` data-i="${i}"` : ''}>
          <div class="rk">${r.rank2027}</div>
          <div class="nm">${esc(r.name)}<small>${esc(r.team || '—')} · ${esc(r.pos)} · ${fmt(r.rate2027)}</small><div class="vb"><i style="width:${((r.value2027 - minV) / (maxV - minV || 1)) * 100}%"></i></div></div>
          <div class="wa-trend">${tr}<small>R${r.round ?? '—'} → R${r.projRound}</small></div></div>`;
      }).join('')}</div></div>`;
    }).join('');
    bindTips($('board'));
    $('hl-yeti').onchange = renderBoard;
    const save = (name, type, text) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('dl-csv').onclick = () => save('westmount-2027-board.csv', 'text/csv', A.toCsv(R.board));
    $('dl-json').onclick = () => save('westmount-2027-board.json', 'application/json', JSON.stringify({
      generated: new Date().toISOString(), statsThrough: R.through,
      skaters: R.board.skaters.map(({ spark, subFor, ...r }) => r), goalies: R.board.goalies.map(({ spark, subFor, ...r }) => r),
    }, null, 2));
  }

  function renderMethod() {
    $('method').innerHTML = `<ul>
      <li><b>Data.</b> Live from westmounthockey.com each time the page opens (confirmed scoresheet credits; the league marks totals provisional). If the site is down, the last copy saved in this browser is shown.</li>
      <li><b>Draft.</b> The 84 locked picks from the draft room, matched to league names (nicknames like Chris/Christopher and spelling differences handled). ${R.unmatched.length ? `Unmatched: ${esc(R.unmatched.join(', '))}.` : 'All picks matched.'}</li>
      <li><b>vs slot.</b> Skaters only, minimum ${A.MIN_GP} games. Skaters are numbered in the order they were drafted, then ranked by points per game; the gap between the two is the score. Defence will naturally look worse here.</li>
      <li><b>Draft grade.</b> A ≥ +10, B ≥ +4, C ≥ –2, D ≥ –8, F below, averaged over each team’s picks.</li>
      <li><b>Goalies.</b> Goals against per game, from final scores in games where he was the team’s listed goalie.</li>
      <li><b>2027 board.</b> This season’s points per game, pulled toward his prior rate (last season blended with five years) by the equivalent of 10 games, compared with the median for his position (forwards ${fmt(R.board.medians.F)}, defence ${fmt(R.board.medians.D)}), and lightly docked for missed games. Projected round assumes about 78 skaters over 14 rounds. It’s a scouting aid, not a prediction.</li></ul>`;
  }

  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => R && renderScatter(), 150); });
  // Load only when the tab is first opened; redraw width-dependent parts each time it is shown.
  document.addEventListener('westmount:season-shown', () => {
    if (!started) { started = true; start(); } else if (R) requestAnimationFrame(renderScatter);
  });
  document.querySelector('.wa-subnav').addEventListener('click', e => {
    const a = e.target.closest('a[href^="#sa-"]');
    if (!a) return;
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1)).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  if (!document.getElementById('season-view').hidden) { started = true; start(); }
})();
