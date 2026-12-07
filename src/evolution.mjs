import { catalog, maxhp, moveSet, name } from './creatures.mjs';
import { mark, record, remember } from './journal.mjs';

export const stones = { leaf: 'Листовой камень', fire: 'Огненный камень', water: 'Водный камень' };

function changeSpecies(s, p, id, now) {
  const previous = p.id;
  const missing = maxhp(p) - p.hp;
  p.id = id;
  p.hp = Math.max(1, maxhp(p) - missing);
  p.pp = Object.fromEntries(moveSet(id).map(move => [move.id, p.pp[move.id] ?? move.pp]));
  const options = catalog[id].abilities.filter(([, hidden]) => !hidden);
  if (!options.some(([ability]) => ability === p.ability)) p.ability = options[0]?.[0] ?? '';
  mark(s, id, true);
  remember(p, 'evolution', s.loc, now, previous);
  record(s, 'evolution', `${name(previous)} → ${name(id)}`, now);
}

export function evolutionReady(p) {
  return catalog[p.id].evolves.find(e => {
    const { to, trigger, minimum_level, minimum_happiness, version_group_id, ...additional } = e;
    return trigger === 'level-up' && Object.keys(additional).length === 0 &&
      (minimum_level || minimum_happiness) &&
      (!minimum_level || p.lv >= Number(minimum_level)) &&
      (!minimum_happiness || p.friend >= 15);
  });
}

export function stoneFor(p) {
  for (const key of Object.keys(stones)) {
    if (catalog[p.id].evolves.some(e => e.trigger_item_id === key + '-stone')) return key;
  }
}

export function useStone(s, p, now) {
  const key = stoneFor(p);
  if (!key || !s.stones[key]) return false;
  const evolution = catalog[p.id].evolves.find(e => e.trigger_item_id === key + '-stone');
  s.stones[key]--;
  changeSpecies(s, p, evolution.to, now);
  p.hp = maxhp(p);
  return true;
}

export function evolve(s, p, now) {
  const evolution = evolutionReady(p);
  if (evolution) changeSpecies(s, p, evolution.to, now);
}

export function gain(s, p, xp, now) {
  p.xp += xp;
  p.friend++;
  while (p.lv < 100 && p.xp >= p.lv * 10) {
    p.xp -= p.lv * 10;
    p.lv++;
    p.hp += 3;
    record(s, 'level', `${name(p.id)} достигает уровня ${p.lv}.`, now);
  }
  if (p.lv === 100) p.xp = Math.min(p.xp, 999);
  evolve(s, p, now);
}
