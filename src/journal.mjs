import { name } from './creatures.mjs';

export function record(s, kind, text, now = Date.now()) {
  s.journal.unshift({ kind, text, at: now, place: s.loc });
}

export function remember(p, kind, place, at = Date.now(), from = null) {
  p.history.push({ kind, at, place, from, species: p.id });
}

export function mark(s, id, caught = false) {
  if (!s.seen.includes(id)) s.seen.push(id);
  if (caught && !s.caught.includes(id)) s.caught.push(id);
}

export function register(s, p, kind, now) {
  mark(s, p.id, true);
  remember(p, kind, s.loc, now);
  record(s, kind, ({ starter: 'Первый спутник: ', catch: 'Пойман ', hatch: 'Из яйца вылупился ' }[kind]) + name(p.id) + (p.shiny ? ' ✨' : ''), now);
}

export function context(s, placeName) {
  return [
    'Pokémon: Oma’s Journey v0.3', `Сезон ${s.season}, серия ${s.ep}. Избегай спойлеров после этой серии.`,
    `Местность: ${placeName}. Значки: ${s.badges.length}. Покедоллары: ${s.money}.`,
    'Команда: ' + s.team.map(p => `${name(p.id)} (ур. ${p.lv}, HP ${p.hp}${p.shiny ? ', шайни' : ''})`).join(', '),
    'Последние записи: ' + s.journal.slice(0, 5).map(e => e.text).join(' / '),
    'Придумай короткую сцену с 2–3 вариантами действий. Не меняй игровые ресурсы.',
  ].join('\n');
}
