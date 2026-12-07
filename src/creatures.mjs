import { catalog } from './data/catalog.mjs';
import { legacyNames } from './data/legacy-names.mjs';

export { catalog };
export const starters = [495, 498, 501];
export const types = ['', 'норма', 'бой', 'полёт', 'яд', 'земля', 'камень', 'жук', 'призрак',
  'сталь', 'огонь', 'вода', 'трава', 'электро', 'психо', 'лёд', 'дракон', 'тьма', 'фея'];
export const typeIcons = ['', '◯', '🥊', '🪽', '☠', '⛰', '◆', '🐛', '✶', '⬡',
  '🔥', '💧', '🌿', '⚡', '✦', '❄', '🐉', '☾', '✧'];
export const natures = ['Спокойный', 'Смелый', 'Осторожный', 'Весёлый', 'Упрямый'];
export const name = id => legacyNames[id] ?? catalog[id]?.name ?? 'Неизвестный вид';
export const rand = (low, high, random = Math.random) => low + Math.floor(random() * (high - low + 1));
export const maxhp = p => 20 + p.lv * 3 + p.iv;
export const alive = p => Boolean(p?.hp > 0);
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export const current = s => s.team[s.active];
export const ready = s => s.team.some(alive);
export function ensureActive(s) {
  if (!alive(current(s)) && ready(s)) s.active = s.team.findIndex(alive);
}

const typeMoves = [
  null, ['Быстрая атака', 15, 1], ['Удар карате', 12], ['Порыв ветра', 14],
  ['Ядовитое жало', 15, 0, 'poison'], ['Грязевой удар', 12], ['Бросок камня', 10],
  ['Укус жука', 12], ['Теневой удар', 12], ['Стальной коготь', 12], ['Уголёк', 15, 0, 'burn'],
  ['Водяная пушка', 15], ['Лозовый хлыст', 15], ['Разряд', 12, 0, 'paralysis'],
  ['Замешательство', 12], ['Ледяной осколок', 12, 1], ['Дыхание дракона', 10],
  ['Укус', 12], ['Волшебный ветер', 12],
];
export const struggle = { id: 'struggle', label: 'Отчаянный удар', type: 1, pp: 0, priority: 0, status: null };
export function moveSet(id) {
  return [...new Set([1, ...catalog[id].types])].map(type => {
    const [label, pp, priority = 0, status = null] = typeMoves[type];
    return { id: String(type), label, type, pp, priority, status };
  });
}

export function make(id, lv, { shiny = false, random = Math.random, rarity = 'common' } = {}) {
  const species = catalog[id];
  const ivs = Array.from({ length: 6 }, () => rand(0, 31, random));
  const abilities = species.abilities.filter(([, hidden]) => !hidden);
  const p = {
    uid: uid(), id, lv, shiny, rarity, iv: Math.floor(ivs[0] * 6 / 32), ivs,
    xp: 0, friend: 0, hp: 0, nature: rand(0, natures.length - 1, random),
    gender: species.gender < 0 ? 'none' : random() * 8 < species.gender ? 'female' : 'male',
    ability: abilities[rand(0, abilities.length - 1, random)]?.[0] ?? '',
    pp: Object.fromEntries(moveSet(id).map(move => [move.id, move.pp])),
    status: null, history: [],
  };
  p.hp = maxhp(p);
  return p;
}
