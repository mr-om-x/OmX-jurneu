import { current, maxhp, alive, moveSet } from './creatures.mjs';
import { places } from './data/region.mjs';
import { record } from './journal.mjs';

export const prices = { balls: 200, potions: 300, greatBalls: 600, leaf: 1200, fire: 1200, water: 1200 };
export function buy(s, item, now) {
  if (s.battle || s.expedition || !places[s.loc].gym || !Object.hasOwn(prices, item) || s.money < prices[item]) return;
  s.money -= prices[item];
  if (Object.hasOwn(s.stones, item)) s.stones[item]++;
  else s[item]++;
  record(s, 'item', 'Покупка совершена.', now);
}

export function restore(s) {
  for (const p of s.team) {
    p.hp = maxhp(p);
    p.status = null;
    p.pp = Object.fromEntries(moveSet(p.id).map(move => [move.id, move.pp]));
  }
}

export function heal(s, now) {
  if (s.battle || s.expedition || !places[s.loc].gym) return;
  restore(s);
  record(s, 'heal', 'Покецентр восстановил здоровье и атаки команды.', now);
}

export function potion(s, now) {
  const p = current(s);
  if (s.expedition || !s.potions || !alive(p) || p.hp === maxhp(p)) return false;
  p.hp = Math.min(maxhp(p), p.hp + 25);
  s.potions--;
  record(s, 'item', 'Зелье восстановило HP.', now);
  return true;
}
