import { catalog, current, maxhp, name } from './creatures.mjs';
import { counter, foe } from './battle.mjs';
import { gain } from './evolution.mjs';
import { record, register } from './journal.mjs';

const rarityFactor = { common: 1, uncommon: 0.92, rare: 0.76, exceptional: 0.62 };
const ballFactor = { balls: 1, greatBalls: 1.5 };

export function catchChance(p, item) {
  const health = 1 - p.hp / maxhp(p);
  const species = 0.45 + 0.55 * (catalog[p.id].rate / 255);
  return Math.min(0.95, (0.19 + 0.66 * health) * species * rarityFactor[p.rarity] *
    (p.status ? 1.45 : 1) * ballFactor[item] * (p.shiny ? 0.87 : 1));
}

export function capture(s, item, now, random = Math.random) {
  if (s.battle?.kind !== 'wild' || !Object.hasOwn(ballFactor, item) || !s[item]) return;
  const target = foe(s);
  s[item]--;
  if (random() >= catchChance(target, item)) {
    record(s, 'turn', name(target.id) + ' вырывается из покебола.', now);
    counter(s, now, random);
    return;
  }
  register(s, target, 'catch', now);
  (s.team.length < 6 ? s.team : s.box).push(target);
  target.friend = 2;
  gain(s, current(s), 20 + target.lv * 3, now);
  s.battle = null;
}
