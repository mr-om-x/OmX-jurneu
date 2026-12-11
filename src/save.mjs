import { catalog, ensureActive, make, maxhp, moveSet, natures, ready, starters } from './creatures.mjs';
import { isOpen, legacyLocations, pathTime, places, region } from './data/region.mjs';
import { rarityFor } from './events.mjs';

import { freshFrontier, validFrontier } from './frontier.mjs';
import { freshDirector } from './director.mjs';
import { validDirector } from './director-contract.mjs';

export const key = 'omaJourney_v03';
export const legacyKey = 'omaJourney_v01';
export const version = 2;
const legacyRare = { 511: 'rare', 513: 'rare', 515: 'rare', 610: 'exceptional' };

export function fresh() {
  return {
    version, revision: 0, season: region.season, ep: region.firstEpisode, loc: region.start,
    money: 3000, balls: 5, greatBalls: 0, potions: 3, stones: { leaf: 0, fire: 0, water: 0 },
    team: [], box: [], seen: [], caught: [], badges: [], active: 0, starter: 0,
    battle: null, journal: [], steps: 0, eventNote: '', expedition: null,
    director: freshDirector(), frontier: freshFrontier(), discoveries: [], visited: [region.start], secrets: [], eggs: [],
  };
}

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value, max = 12_000) => typeof value === 'string' && value.length <= max;
const arrange = (value, every, max = Infinity) => Array.isArray(value) && value.length <= max && value.every(every);
const id = value => Number.isInteger(value) && Object.hasOwn(catalog, value);
const place = value => typeof value === 'string' && Object.hasOwn(places, value);
const shot = p => isObject(p) && id(p.id) && integer(p.lv, 1, 100);
const date = value => integer(value, 0, 8_640_000_000_000_000);
function requireCheck(result) {
  if (!result) throw new Error('Некорректное сохранение');
}

function validHistory(h) {
  return isObject(h) && text(h.kind, 30) && date(h.at) && place(h.place) &&
    id(h.species) && (h.from === null || id(h.from));
}

function validCreature(p) {
  return shot(p) && text(p.uid, 100) && Boolean(p.uid) && typeof p.shiny === 'boolean' &&
    ['common', 'uncommon', 'rare', 'exceptional'].includes(p.rarity) &&
    integer(p.iv, 0, 5) && integer(p.hp, 0, maxhp(p)) &&
    arrange(p.ivs, number => integer(number, 0, 31), 6) && p.ivs.length === 6 &&
    integer(p.friend) && integer(p.xp) && integer(p.nature, 0, natures.length - 1) &&
    ['male', 'female', 'none'].includes(p.gender) && text(p.ability, 100) &&
    [null, 'burn', 'poison', 'paralysis'].includes(p.status) && isObject(p.pp) &&
    moveSet(p.id).every(move => integer(p.pp[move.id], 0, move.pp)) && arrange(p.history, validHistory);
}

function validEvent(e) {
  if (!isObject(e) || !place(e.loc) || !places[e.loc].pool) return false;
  if (['wild', 'trail', 'egg'].includes(e.kind)) return validCreature(e.p) && e.p.hp > 0 && !catalog[e.p.id].legend;
  if (e.kind === 'trainer') return arrange(e.foes, p => validCreature(p) && p.hp > 0 && !catalog[p.id].legend, 6) && e.foes.length > 0;
  if (['balls', 'potions', 'money'].includes(e.kind)) return integer(e.amount, 1, 1000);
  return e.kind === 'incident' || (e.kind === 'secret' && Boolean(places[e.loc].secret));
}

function validTrip(s) {
  const trip = s.expedition;
  if (trip === null) return true;
  if (!isObject(trip) || s.battle || trip.from !== s.loc || !isOpen(trip.to, s.ep) ||
    !date(trip.start) || !date(trip.end) || trip.end <= trip.start ||
    !arrange(trip.events, e => validEvent(e) && e.loc === trip.to, 5)) return false;
  return trip.kind === 'travel' ? Boolean(pathTime(trip.from, trip.to)) :
    trip.kind === 'survey' && trip.from === trip.to && Boolean(places[trip.to].pool);
}

function validBattle(s) {
  const b = s.battle;
  return b === null || (isObject(b) && ready(s) && ['wild', 'trainer', 'gym'].includes(b.kind) &&
    arrange(b.foes, validCreature, 6) && integer(b.index, 0, b.foes.length - 1) && b.foes[b.index].hp > 0 &&
    (b.kind === 'gym' ? [1, 2].includes(b.gym) && b.gym === places[s.loc].gym && !s.badges.includes(b.gym) :
      b.gym === null && (b.kind !== 'wild' || b.foes.length === 1)));
}

function validate(s) {
  requireCheck(isObject(s) && s.version === version && integer(s.revision) && s.season === region.season &&
    integer(s.ep, region.firstEpisode, region.lastEpisode) && isOpen(s.loc, s.ep) &&
    [s.money, s.balls, s.greatBalls, s.potions, s.steps].every(v => integer(v)) &&
    isObject(s.stones) && ['leaf', 'fire', 'water'].every(k => integer(s.stones[k])) &&
    arrange(s.team, validCreature, 6) && arrange(s.box, validCreature) &&
    integer(s.active, 0, Math.max(0, s.team.length - 1)) && (s.team.length ? starters.includes(s.starter) : s.starter === 0) &&
    arrange(s.seen, id, 156) && arrange(s.caught, id, 156) && arrange(s.badges, b => [1, 2].includes(b), 2) &&
    arrange(s.visited, v => isOpen(v, s.ep)) && s.visited.includes(s.loc) &&
    arrange(s.secrets, v => isOpen(v, s.ep) && Boolean(places[v].secret)) &&
    text(s.eventNote) && arrange(s.journal, e => isObject(e) && text(e.kind, 30) &&
      text(e.text) && (e.at === null || date(e.at)) && (e.place === null || place(e.place))) &&
    arrange(s.discoveries, e => validEvent(e) && isOpen(e.loc, s.ep)) &&
    arrange(s.eggs, e => isObject(e) && validCreature(e.p) && isOpen(e.loc, s.ep) && date(e.at)) &&
    validBattle(s) && validTrip(s) && validDirector(s.director, s.ep) && validFrontier(s.frontier, s));
  return s;
}

function legacyCreature(old, location) {
  requireCheck(shot(old) && integer(old.hp, 0, 400));
  const weight = places[location]?.pool?.find(([species]) => species === old.id)?.[1];
  const rarity = weight ? rarityFor(weight) : legacyRare[old.id] ?? 'common';
  const p = make(old.id, old.lv, { shiny: Boolean(old.shiny), rarity });
  if (integer(old.iv, 0, 5)) {
    p.iv = old.iv;
    p.ivs[0] = Math.ceil(old.iv * 32 / 6);
  }
  p.hp = Math.min(old.hp, maxhp(p));
  p.xp = integer(old.xp) ? old.xp : 0;
  p.friend = integer(old.friend) ? old.friend : 0;
  return p;
}

function legacyEvent(e, location) {
  requireCheck(isObject(e) && ['wild', 'balls', 'money'].includes(e.kind) && place(location));
  if (e.kind === 'wild') return { kind: e.kind, loc: location, p: legacyCreature(e.p, location) };
  return { kind: e.kind, loc: location, amount: e.amount };
}

function migrateV1(old) {
  requireCheck(arrange(old.team, shot, 6) && arrange(old.box, shot) &&
    integer(old.loc, 0, legacyLocations.length - 1) && arrange(old.log, line => text(line)));
  const loc = legacyLocations[old.loc];
  const s = {
    ...fresh(), ep: old.ep, loc, money: old.money, balls: old.balls, potions: old.potions,
    stones: old.stones, team: old.team.map(p => legacyCreature(p, loc)),
    box: old.box.map(p => legacyCreature(p, loc)), seen: old.seen, caught: old.caught,
    badges: old.badges, starter: old.starter, active: old.active, steps: old.steps ?? 0,
    eventNote: old.eventNote ?? '', visited: [...new Set([region.start, loc])],
    journal: old.log.map(line => ({ kind: 'legacy', text: line, at: null, place: null })),
  };
  if (old.battle) {
    requireCheck(arrange(old.battle.foes, shot, 6));
    s.battle = { kind: old.battle.kind, gym: old.battle.gym ?? null, index: old.battle.index,
      foes: old.battle.foes.map(p => legacyCreature(p, loc)) };
    ensureActive(s);
  }
  if (old.expedition) {
    const from = legacyLocations[old.expedition.loc];
    requireCheck(arrange(old.expedition.events, isObject, 5));
    s.expedition = { kind: 'survey', from, to: from, start: old.expedition.start, end: old.expedition.end,
      events: old.expedition.events.map(e => legacyEvent(e, from)) };
  }
  if (old.discoveries != null) {
    requireCheck(arrange(old.discoveries, isObject));
    s.discoveries = old.discoveries.map(e => legacyEvent(e, legacyLocations[e.loc]));
  }
  return s;
}

export function decode(raw) {
  const s = JSON.parse(raw);
  if (s?.version === 1) return validate(migrateV1(s));
  if (s?.version === version && !Object.hasOwn(s, 'director')) s.director = freshDirector();
  if (s?.version === version && !Object.hasOwn(s, 'frontier')) s.frontier = freshFrontier();
  return validate(s);
}

export function load(storage) {
  const saved = storage.getItem(key);
  if (saved !== null) return { state: decode(saved), migrated: false };
  const legacy = storage.getItem(legacyKey);
  if (legacy !== null) return { state: decode(legacy), migrated: true };
  return { state: fresh(), migrated: false };
}
