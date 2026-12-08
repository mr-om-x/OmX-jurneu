import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, make, maxhp } from '../src/creatures.mjs';
import { attack, effect } from '../src/battle.mjs';
import { catchChance } from '../src/capture.mjs';
import { execute } from '../src/engine.mjs';
import { environment, weatherWeight } from '../src/environment.mjs';
import { places } from '../src/data/region.mjs';
import { decode, fresh, key, legacyKey, load } from '../src/save.mjs';

const time = Date.UTC(2026, 11, 8, 8);
const roll = () => 0;
const game = () => {
  const state = fresh();
  execute(state, 'start', [495], time, roll);
  return state;
};
const roundTrip = s => decode(JSON.stringify(s));
const legacyMon = { id: 495, lv: 8, iv: 4, hp: 36, shiny: true, xp: 19, friend: 7 };
const oldSave = () => ({
  version: 1, ep: 9, loc: 2, starter: 495, team: [legacyMon],
  box: [{ ...legacyMon, id: 506 }], active: 0, money: 2030, balls: 4, potions: 2,
  stones: { leaf: 1, fire: 0, water: 0 }, badges: [1], seen: [495, 506], caught: [495, 506],
  log: ['Запись из v0.2'], eventNote: 'Старая заметка', steps: 14, battle: null,
  expedition: { start: time - 300_000, end: time, loc: 2, events: [{ kind: 'money', amount: 120 }] },
  discoveries: [{ kind: 'wild', loc: 2, p: { ...legacyMon, id: 540 } }],
});

test('new journey, starter, local catalog and persistent individual stats', () => {
  const s = game();
  assert.equal(Object.keys(catalog).length, 156);
  assert.equal(s.ep, 9);
  assert.equal(s.loc, 'striaton');
  assert.equal(s.team[0].id, 495);
  assert.deepEqual(s.caught, [495]);
  assert.equal(s.team[0].history[0].kind, 'starter');
  assert.deepEqual(roundTrip(s), s);
});

test('migrates v0.2 inventory, active expedition, box, notes and existing encounters', () => {
  const old = oldSave();
  const storage = new Map([[legacyKey, JSON.stringify(old)]]);
  const result = load({ getItem: k => storage.get(k) ?? null });
  const s = result.state;
  assert.equal(result.migrated, true);
  assert.equal(s.loc, 'woodland');
  assert.equal(s.team[0].hp, 36);
  assert.equal(s.team[0].iv, 4);
  assert.equal(s.team[0].shiny, true);
  assert.equal(s.team[0].xp, 19);
  assert.deepEqual(s.badges, [1]);
  assert.equal(s.box[0].id, 506);
  assert.equal(s.eventNote, old.eventNote);
  assert.equal(s.journal[0].at, null);
  assert.equal(s.expedition.events[0].amount, 120);
  assert.equal(s.discoveries[0].p.id, 540);
  storage.set(key, JSON.stringify(s));
  assert.equal(load({ getItem: k => storage.get(k) ?? null }).migrated, false);
});

test('preserves an in-progress battle when opening a v0.2 save', () => {
  const old = oldSave();
  old.expedition = null;
  old.battle = { kind: 'wild', index: 0, foes: [{ ...legacyMon, id: 610, hp: 11 }] };
  const s = roundTrip(old);
  assert.equal(s.battle.foes[0].hp, 11);
  assert.equal(s.battle.foes[0].rarity, 'exceptional');
  assert.equal(s.battle.foes[0].shiny, true);
  assert.deepEqual(roundTrip(s), s);
});

test('denies shortcuts through locked or nonadjacent locations', () => {
  const s = game();
  execute(s, 'travel', ['nacrene', false], time);
  execute(s, 'travel', ['route-3', false], time);
  assert.equal(s.loc, 'striaton');
  execute(s, 'episode', [14, 14], time);
  execute(s, 'travel', ['nacrene', false], time);
  assert.equal(s.loc, 'striaton');
  execute(s, 'travel', ['route-3', false], time);
  execute(s, 'travel', ['nacrene', true], time, roll);
  assert.equal(s.loc, 'route-3');
  assert.equal(s.expedition.end, time + 180_000);
  execute(s, 'collect', [], time + 180_000);
  assert.equal(s.loc, 'nacrene');
  execute(s, 'travel', ['route-3', false], time + 180_001);
  assert.equal(s.loc, 'route-3');
  assert.deepEqual(s.visited, ['striaton', 'route-3', 'nacrene']);
});

test('completes a closed expedition and consumes all rewards once', () => {
  const s = game();
  execute(s, 'travel', ['woodland', false], time);
  execute(s, 'expedition', [15], time, () => 0.64);
  execute(s, 'collect', [], time + 1);
  assert.equal(s.discoveries.length, 0);
  const resumed = roundTrip(s);
  execute(resumed, 'collect', [], time + 900_000);
  assert.equal(resumed.discoveries.length, 3);
  for (let index = 0; index < 3; index++) execute(resumed, 'resolve', [0, false], time + 900_000);
  const settled = roundTrip(resumed);
  assert.equal(settled.money, 3432);
  execute(settled, 'collect', [], time + 900_001);
  execute(settled, 'resolve', [0, false], time + 900_001);
  assert.equal(settled.money, resumed.money);
  assert.equal(settled.expedition, null);
});

test('capture uses HP, status, ball and rarity, and records the encounter history', () => {
  const s = game();
  execute(s, 'travel', ['woodland', false], time);
  execute(s, 'encounter', ['wild'], time, roll);
  const p = s.battle.foes[0];
  assert.ok(catchChance(p, 'greatBalls') > catchChance(p, 'balls'));
  assert.ok(catchChance({ ...p, hp: 1, status: 'poison' }, 'balls') > catchChance(p, 'balls'));
  assert.ok(catchChance({ ...p, rarity: 'exceptional' }, 'balls') < catchChance(p, 'balls'));
  execute(s, 'catch', ['balls'], time, roll);
  assert.equal(s.balls, 4);
  assert.equal(s.team.length, 2);
  assert.equal(s.team[1].history[0].place, 'woodland');
  assert.equal(s.battle, null);
});

test('battle supports PP, type immunities, level evolution and stone evolution', () => {
  const s = game();
  const p = s.team[0];
  p.lv = 16;
  p.hp = maxhp(p);
  p.xp = 159;
  execute(s, 'travel', ['route-2', false], time);
  execute(s, 'encounter', ['wild'], time, roll);
  s.battle.foes[0].hp = 1;
  const before = p.pp['1'];
  attack(s, '1', time, roll);
  assert.equal(effect(13, 529), 0);
  assert.equal(effect(10, 540), 4);
  assert.equal(p.pp['1'], before - 1);
  assert.equal(p.id, 496);
  assert.equal(p.history.at(-2).kind, 'evolution');
  s.team.push(make(511, 10));
  s.stones.leaf++;
  execute(s, 'stone', [1], time);
  assert.equal(s.team[1].id, 512);
  assert.equal(s.stones.leaf, 0);
  assert.deepEqual(roundTrip(s), s);
});

test('gym awards a single badge after the full team is defeated', () => {
  const s = game();
  execute(s, 'gym', [], time);
  for (const target of s.battle.foes) {
    target.hp = 1;
    execute(s, 'attack', ['1'], time, roll);
  }
  assert.deepEqual(s.badges, [1]);
  assert.equal(s.money, 4500);
  execute(s, 'gym', [], time);
  assert.equal(s.battle, null);
});

test('finds an egg and hidden location without adding unencountered entries to the dex', () => {
  const s = game();
  execute(s, 'travel', ['woodland', false], time);
  execute(s, 'expedition', [5], time, () => 0.85);
  execute(s, 'collect', [], time + 300_000);
  execute(s, 'resolve', [0, false], time + 300_000);
  assert.equal(s.eggs.length, 1);
  assert.equal(s.seen.length, 1);
  execute(s, 'hatch', [0], time + 1_200_000);
  assert.equal(s.team[1].lv, 1);
  assert.equal(s.seen.length, 2);
  execute(s, 'survey', [], time + 1_200_000, () => 0.89);
  execute(s, 'resolve', [0, false], time + 1_200_000);
  assert.deepEqual(s.secrets, ['woodland']);
});

test('stable weather, day/night weights and safe import validation', () => {
  assert.deepEqual(environment(places.pond, time), environment(places.pond, time + 1000));
  assert.ok(weatherWeight([11], { weather: 'rain', period: 'day' }) >
    weatherWeight([11], { weather: 'clear', period: 'day' }));
  assert.ok(weatherWeight([17], { weather: 'clear', period: 'night' }) >
    weatherWeight([17], { weather: 'clear', period: 'day' }));
  const invalid = game();
  invalid.discoveries.push({ kind: 'money', loc: 'woodland', amount: -2 });
  assert.throws(() => roundTrip(invalid), /Некорректное/);
  const locked = game();
  locked.loc = 'nacrene';
  assert.throws(() => roundTrip(locked), /Некорректное/);
  const future = { ...fresh(), version: 500 };
  assert.throws(() => roundTrip(future), /Некорректное/);
});
