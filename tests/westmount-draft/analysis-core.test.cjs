'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../public/westmount-draft/analysis-core.js');

const api = name => ({ name, gp: 10, points: 5 });

test('matches draft ids to league names across nicknames, accents and quotes', () => {
  const pool = [
    api('Chris Ong Tone'), api('Steve McAlear'), api('Peter McAlear'), api('Nick Timmins'),
    api('Brendan Timmins'), api('Michaël Larose'), api('Jared "Mad Dog" Lach'),
    api('Jean-Francois Pilon'), api('David Stenason'), api('Mitchell Fersten'),
    api('Daniel Masnaghetti'), api('David Peterson'), api('Sam Cohen'), api('Stephane Cohen'),
  ];
  const cases = {
    'Ong Tone, Christopher': 'Chris Ong Tone', 'McAlear, Steven': 'Steve McAlear',
    'Timmins, Nicholas': 'Nick Timmins', 'Larose, Michael': 'Michaël Larose',
    'Lach, Jared': 'Jared "Mad Dog" Lach', 'Pilon, Jean-François': 'Jean-Francois Pilon',
    'Stenason, David I.': 'David Stenason', 'Hodge-Masnaghetti': 'Daniel Masnaghetti',
    'Petersen, David': 'David Peterson', 'Cohen, Samuel': 'Sam Cohen',
  };
  for (const [id, expected] of Object.entries(cases)) assert.equal(A.matchPlayer(id, pool)?.name, expected, id);
});

test('prefers the regular record over a zero-game duplicate and ignores substitutes', () => {
  const pool = [{ name: 'Evan Yarrow', gp: 0 }, { name: 'Evan "The Wall" Yarrow', gp: 13 }, { name: 'Substitute #30', gp: 0 }];
  assert.equal(A.matchPlayer('Yarrow, Evan', pool).gp, 13);
  assert.equal(A.matchPlayer('Substitute', pool), null);
});

test('does not pair different people who share a last name', () => {
  assert.equal(A.matchPlayer('Clarke, Lucas', [api('Noah Clarke')]), null);
});

test('analyse ranks picks against production and flags team moves', () => {
  const teams = ['Hawks', 'Yeti'].map((name, i) => ({ id: String(i + 1), name, gp: 10, wins: 5, losses: 5, ties: 0, points: 10 - i, gf: 30, ga: 30, differential: 0 }));
  const player = (name, teamId, gp, points) => ({ name, teamId, teamIds: [teamId], gp, goals: points, assists: 0, points, pim: 0, wins: null, logs: [] });
  const payload = {
    teams, games: [], manualImport: { throughDate: '2026-11-19', pages: 4 },
    players: [player('Ann Alpha', '1', 10, 2), player('Bob Beta', '2', 10, 20), player('Cal Gamma', '1', 8, 8)],
  };
  const locked = { history: [
    { id: 'Alpha, Ann', team: 'Hawks', pick: 1 }, { id: 'Beta, Bob', team: 'Yeti', pick: 2 }, { id: 'Gamma, Cal', team: 'Yeti', pick: 3 },
  ] };
  const result = A.analyse(payload, [], locked, {});
  const byName = Object.fromEntries(result.rows.map(r => [r.name, r]));
  assert.equal(byName['Bob Beta'].ppgRank, 1);
  assert.equal(byName['Bob Beta'].vsSlot, 1);
  assert.equal(byName['Ann Alpha'].vsSlot, -2);
  assert.equal(byName['Cal Gamma'].moved, true);
  assert.equal(result.board.skaters[0].name, 'Bob Beta');
  assert.match(A.toCsv(result.board).split('\n')[0], /^rank2027,tier,projRound,name/);
});
