import { catalog, make, rand } from './creatures.mjs';
import { environment, weatherWeight } from './environment.mjs';

export const rarityLabels = { common: 'Обычный', uncommon: 'Необычный', rare: 'Редкий', exceptional: 'Исключительно редкий' };
export const rarityFor = weight => weight <= 1 ? 'exceptional' : weight <= 10 ? 'rare' : weight <= 19 ? 'uncommon' : 'common';
const eligible = place => place.pool.filter(([id]) => !catalog[id].legend);
const shiny = random => random() < 1 / 1024;

export function wild(place, now, random = Math.random, rareOnly = false) {
  let pool = eligible(place);
  const rare = pool.filter(([, weight]) => weight <= 10);
  if (rareOnly && rare.length) pool = rare;
  const conditions = environment(place, now);
  const weighted = pool.map(([id, weight]) => [id, weight, weight * weatherWeight(catalog[id].types, conditions)]);
  let roll = random() * weighted.reduce((sum, entry) => sum + entry[2], 0);
  const choice = weighted.find(entry => (roll -= entry[2]) < 0) ?? weighted[0];
  return make(choice[0], rand(...place.levels, random), { shiny: shiny(random), rarity: rarityFor(choice[1]), random });
}

export function trainer(place, now, random = Math.random) {
  return [0, 1].map(() => {
    const p = wild(place, now, random);
    p.shiny = false;
    p.rarity = 'common';
    return p;
  });
}

export function discovery(place, now, random = Math.random, { passive = false, hasSecret = false } = {}) {
  const base = { loc: place.id };
  const roll = random();
  const weather = environment(place, now).weather;
  if (roll < (weather === 'storm' ? 0.48 : 0.55)) return { ...base, kind: 'wild', p: wild(place, now, random) };
  if (roll < 0.61) return { ...base, kind: 'balls', amount: rand(1, 2, random) };
  if (roll < 0.70) return { ...base, kind: 'money', amount: rand(80, 180, random) };
  if (roll < 0.77 && place.trainer) return { ...base, kind: 'trainer', foes: trainer(place, now, random) };
  if (roll < 0.83) return { ...base, kind: 'trail', p: wild(place, now, random, true) };
  if (roll < 0.88 && passive) return { ...base, kind: 'egg', p: wild(place, now, random) };
  if (roll < 0.92 && place.secret && !hasSecret) return { ...base, kind: 'secret' };
  if (roll < 0.96) return { ...base, kind: 'incident' };
  return { ...base, kind: 'potions', amount: 1 };
}
