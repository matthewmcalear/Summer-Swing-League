/*
 * Westmount season analysis: joins the locked 2026 draft (locked-draft-2026.js)
 * and the pre-draft player file (data.js) to live league statistics from
 * westmounthockey.com/api/hockey, then ranks how picks are performing and
 * builds a 2027 draft board. Pure functions only; no DOM or network.
 */
(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core;
  else root.WestmountAnalysis = core;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TEAM_ORDER = ['Hawks', 'Kings', 'Coyotes', 'Lightning', 'Yeti', 'Devils'];
  // Distinct on a dark background (the league site's own colours repeat red three times).
  const TEAM_COLORS = Object.freeze({
    Hawks: '#f43f5e', Kings: '#c084fc', Coyotes: '#fb923c',
    Lightning: '#3b82f6', Yeti: '#22d3ee', Devils: '#22c55e',
  });
  const FALLBACK_CAPTAINS = Object.freeze({
    Yeti: 'McAlear, Steven', Devils: 'Murciano, Emile', Kings: 'Mashaal, Alexander',
    Lightning: 'Martin, Philippe', Hawks: 'Ciampini, Adam', Coyotes: 'Kelly-Menard, Keane',
  });
  // Draft-file names the league site spells differently enough that rules can't pair them.
  const ALIASES = Object.freeze({
    'Hodge-Masnaghetti': 'Daniel Masnaghetti',
    'Petersen, David': 'David Peterson',
    'Gottlieb August, Richard': 'Richard August',
  });
  const NICKNAMES = [
    ['chris', 'christopher'], ['mike', 'michael', 'michael'], ['steve', 'steven', 'stephen'],
    ['nick', 'nicholas', 'nicolas', 'nic'], ['sam', 'samuel'], ['alex', 'alexander', 'alexandre'],
    ['nikki', 'nikola'], ['ben', 'benjamin'], ['dave', 'david'], ['dan', 'daniel'],
    ['tom', 'thomas'], ['matt', 'matthew'], ['josh', 'joshua'], ['jeff', 'jeffrey'],
  ];
  const MIN_GP = 5;

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const round2 = v => Math.round(v * 100) / 100;
  function tokens(name) {
    return String(name || '').replace(/"[^"]*"/g, ' ').replace(/\(.*?\)/g, ' ')
      .normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
  }
  const key = name => tokens(name).sort().join(' ');
  function splitDraftName(id) {
    if (!id.includes(',')) return { first: [], last: tokens(id) };
    const [last, first] = id.split(',');
    return { first: tokens(first).filter(t => t.length > 1), last: tokens(last) };
  }
  function firstCompatible(a, b) {
    if (!a || !b) return true;
    if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
    return NICKNAMES.some(g => g.includes(a) && g.includes(b));
  }
  const isSubRecord = p => /substitute|\(sub\)/i.test(p.name || '');

  /** Pair a draft-file id ("Last, First") with one league-site player record. */
  function matchPlayer(id, apiPlayers) {
    const byGp = list => list.slice().sort((a, b) => (b.gp || 0) - (a.gp || 0))[0] || null;
    const real = apiPlayers.filter(p => !isSubRecord(p));
    if (ALIASES[id]) return byGp(real.filter(p => p.name === ALIASES[id]));
    const k = key(id.includes(',') ? id.split(',').reverse().join(' ') : id);
    const exact = real.filter(p => key(p.name) === k);
    if (exact.length) return byGp(exact);
    const { first, last } = splitDraftName(id);
    const cands = real.filter(p => {
      const t = tokens(p.name);
      if (!last.every(x => t.includes(x))) return false;
      const rest = t.filter(x => !last.includes(x));
      return !first.length || !rest.length || firstCompatible(first[0], rest[0]);
    });
    const named = cands.filter(p => tokens(p.name).length > last.length);
    const pool = named.length ? named : cands;
    if (pool.length === 1) return pool[0];
    if (!first.length && pool.length) return byGp(pool);
    return null;
  }

  const median = v => {
    if (!v.length) return null;
    const s = v.slice().sort((a, b) => a - b), i = Math.floor(s.length / 2);
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  };
  // Same blend as the draft engine: last season's rate with the five-year rate.
  function priorRate(p) {
    if (!p) return null;
    const recent = isNum(p.gp) && p.gp > 0 && isNum(p.pts) ? p.pts / p.gp : null;
    const career = isNum(p.y5gp) && p.y5gp > 0 && isNum(p.y5pts) ? p.y5pts / p.y5gp : null;
    if (recent == null) return career;
    if (career == null) return recent;
    const w = Math.min(0.75, Math.max(0.35, p.gp / (p.gp + 16)));
    return recent * w + career * (1 - w);
  }
  const posOf = (d, a) => {
    const p = (d && d.pos) || (a && a.position) || '';
    return p === 'G' ? 'G' : /D/.test(p) && !/F/.test(p) ? 'D' : /F\/D|D\/F/.test(p) ? 'F/D' : p === 'F' ? 'F' : '?';
  };

  function goalieLine(a, gamesById) {
    let gp = 0, ga = 0, so = 0;
    for (const l of a.logs || []) {
      if (l.isSubstitute || l.teamId !== a.teamId) continue;
      const g = gamesById.get(l.gameId);
      if (!g || g.status !== 'final' || !isNum(g.homeScore)) continue;
      const against = g.homeId === l.teamId ? g.awayScore : g.homeScore;
      gp++; ga += against; if (against === 0) so++;
    }
    return { ggp: gp, ga, gaa: gp ? round2(ga / gp) : null, so };
  }

  /**
   * Build one row per draft pick plus undrafted regulars.
   * api: the /api/hockey payload; players: data.js PLAYERS; locked: LOCKED_DRAFT_2026.
   */
  function analyse(api, players, locked, captainIds = FALLBACK_CAPTAINS) {
    const teamById = new Map(api.teams.map(t => [t.id, t]));
    const teamName = id => (teamById.get(id) || {}).name || null;
    const gamesById = new Map((api.games || []).map(g => [g.id, g]));
    const byId = new Map(players.map(p => [p.id, p]));
    const captains = new Set(Object.values(captainIds));
    const used = new Set(), rows = [], unmatched = [];

    const build = (draft, d, a) => {
      const pos = posOf(d, a);
      const goalie = pos === 'G' || (a && a.wins != null && a.gp > 0 && !a.points);
      const team = a ? teamName(a.teamId) : null;
      const logs = a ? (a.logs || []).filter(l => !l.isSubstitute && l.teamId === a.teamId)
        .sort((x, y) => x.date.localeCompare(y.date)) : [];
      const subFor = {};
      if (a) for (const l of a.logs || []) if (l.teamId !== a.teamId) {
        const n = teamName(l.teamId); subFor[n] = (subFor[n] || 0) + 1;
      }
      const teamGp = team ? teamById.get(a.teamId).gp : null;
      const r = {
        id: draft ? draft.id : a.name, name: a ? a.name.replace(/\s*"[^"]*"\s*/g, ' ').trim() : draft.id,
        nickname: a && /"([^"]*)"/.test(a.name) ? a.name.match(/"([^"]*)"/)[1] : null,
        pick: draft ? draft.pick : null, round: draft ? Math.floor((draft.pick - 1) / 6) + 1 : null,
        drafted: draft ? draft.team : null, team, moved: !!(draft && team && team !== draft.team),
        captain: !!(draft && captains.has(draft.id)), goalie, pos: goalie ? 'G' : pos,
        gp: a ? a.gp : 0, g: a ? a.goals : 0, a: a ? a.assists : 0, pts: a ? a.points : 0,
        pim: a ? a.pim : 0, gwg: a ? a.gwg || 0 : 0,
        ppg: a && a.gp ? round2(a.points / a.gp) : null,
        teamGp, attendance: teamGp ? Math.min(1, (a ? a.gp : 0) / teamGp) : null,
        spark: logs.slice(-12).map(l => ({ date: l.date, pts: l.points, g: l.goals })),
        subFor, lyPpg: d && isNum(d.gp) && d.gp > 0 && isNum(d.ppg) ? d.ppg : null, lyPts: d ? d.pts : null,
        lyRound: d ? d.lyRound : null, lyTeam: d ? d.lyTeam : null, age: d ? d.age : null,
        prior: priorRate(d), matched: !!a,
        w: a ? a.wins : null, l: a ? a.losses : null, t: a ? a.ties : null,
      };
      if (goalie && a) Object.assign(r, goalieLine(a, gamesById));
      return r;
    };

    for (const h of locked.history) {
      const a = matchPlayer(h.id, api.players.filter(p => !used.has(p)));
      if (a) used.add(a); else unmatched.push(h.id);
      rows.push(build(h, byId.get(h.id), a));
    }
    const extras = api.players.filter(p => !used.has(p) && !isSubRecord(p) && p.gp >= 3)
      .map(a => build(null, null, a));

    const skaters = rows.filter(r => !r.goalie);
    skaters.slice().sort((x, y) => x.pick - y.pick).forEach((r, i) => { r.skaterPick = i + 1; });
    const qualified = skaters.filter(r => r.gp >= MIN_GP);
    qualified.slice().sort((x, y) => y.ppg - x.ppg || y.pts - x.pts)
      .forEach((r, i) => { r.ppgRank = i + 1; r.vsSlot = r.skaterPick - r.ppgRank; });

    const rounds = [];
    for (let rd = 1; rd <= Math.max(...rows.map(r => r.round)); rd++) {
      const q = qualified.filter(r => r.round === rd);
      rounds.push({ round: rd, n: q.length, avgPpg: q.length ? round2(q.reduce((s, r) => s + r.ppg, 0) / q.length) : null });
    }

    const teams = TEAM_ORDER.map(n => api.teams.find(t => t.name === n)).filter(Boolean)
      .concat(api.teams.filter(t => !TEAM_ORDER.includes(t.name)))
      .map(t => {
        const picks = rows.filter(r => r.drafted === t.name);
        const graded = picks.filter(r => isNum(r.vsSlot));
        const roster = rows.concat(extras).filter(r => r.team === t.name);
        const goalie = roster.filter(r => r.goalie && r.gp).sort((a, b) => b.gp - a.gp)[0] || null;
        return {
          name: t.name, logo: t.logo, color: TEAM_COLORS[t.name] || '#94a3b8', gp: t.gp, w: t.wins, l: t.losses,
          t: t.ties, points: t.points, gf: t.gf, ga: t.ga, diff: t.differential, streak: t.streak, pct: t.pct,
          draftScore: graded.length ? round2(graded.reduce((s, r) => s + r.vsSlot, 0) / graded.length) : null,
          picks, roster, goalie,
          skaterPts: roster.filter(r => !r.goalie).reduce((s, r) => s + (r.pts || 0), 0),
        };
      }).sort((a, b) => b.points - a.points || b.diff - a.diff);

    const board = project2027(rows.concat(extras));
    return { rows, extras, skaters, qualified, rounds, teams, board, unmatched,
      through: (api.manualImport || {}).throughDate || null, games: (api.manualImport || {}).pages || null,
      importedAt: (api.manualImport || {}).importedAt || api.importedAt || null };
  }

  /**
   * 2027 value: this season's points per game, pulled toward the player's prior
   * rate (last season + five years) in proportion to how few games he has played,
   * then scored against the median for his position. Same scale as the draft
   * engine (12 = average). Thin attendance costs up to 3 points.
   */
  function project2027(all) {
    const sk = all.filter(r => !r.goalie && (r.gp > 0 || r.prior != null));
    const posKey = r => (r.pos === 'D' ? 'D' : 'F');
    const cur = { F: [], D: [] };
    for (const r of sk) if (r.gp >= MIN_GP) cur[posKey(r)].push(r.ppg);
    const med = { F: median(cur.F) ?? 0.8, D: median(cur.D) ?? median(cur.F) ?? 0.6 };
    const K = 10;
    for (const r of sk) {
      const base = r.prior != null ? r.prior : med[posKey(r)];
      const rate = (r.pts + base * K) / (r.gp + K);
      const att = r.attendance == null ? 0.7 : r.attendance;
      r.rate2027 = round2(rate);
      r.value2027 = round2(12 + (rate - med[posKey(r)]) * 28 - (1 - att) * 3);
    }
    const ranked = sk.slice().sort((a, b) => b.value2027 - a.value2027);
    const tiers = [[6, 'Elite'], [18, 'First line'], [36, 'Core'], [60, 'Depth'], [Infinity, 'Late']];
    ranked.forEach((r, i) => {
      r.rank2027 = i + 1;
      r.projRound = Math.min(14, Math.ceil((i + 1) / (78 / 14)));
      r.tier = tiers.find(([n]) => i < n)[1];
      r.trend = r.round ? r.round - r.projRound : null; // + means worth an earlier round than he went
    });
    const goalies = all.filter(r => r.goalie && r.gp > 0).sort((a, b) =>
      (a.gaa ?? 99) - (b.gaa ?? 99) || (b.w || 0) - (a.w || 0));
    goalies.forEach((g, i) => { g.rank2027 = i + 1; });
    return { skaters: ranked, goalies, medians: med };
  }

  function toCsv(board) {
    const cols = ['rank2027', 'tier', 'projRound', 'name', 'pos', 'team', 'drafted', 'round', 'gp', 'g', 'a', 'pts', 'ppg', 'lyPpg', 'value2027', 'attendance'];
    const esc = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    return [cols.join(','), ...board.skaters.map(r => cols.map(c => esc(c === 'attendance' && r[c] != null ? round2(r[c]) : r[c])).join(','))].join('\n');
  }

  return { TEAM_COLORS, TEAM_ORDER, MIN_GP, matchPlayer, priorRate, analyse, project2027, toCsv, tokens };
});
