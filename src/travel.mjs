import { ready } from './creatures.mjs';
import { isOpen, pathTime, places } from './data/region.mjs';
import { beginBattle } from './battle.mjs';
import { discovery } from './events.mjs';
import { record, register } from './journal.mjs';

export const minutes = [5, 15, 25];

export function arrive(s, to, now) {
  s.loc = to;
  if (!s.visited.includes(to)) s.visited.push(to);
  record(s, 'travel', 'Прибытие · ' + places[to].name, now);
}

export function travel(s, to, timed, now, random = Math.random) {
  const duration = pathTime(s.loc, to);
  if (!duration || !isOpen(to, s.ep) || s.battle || s.expedition) return;
  if (!timed) {
    arrive(s, to, now);
    return;
  }
  const place = places[to];
  const end = now + duration * 60_000;
  const events = place.pool ? [discovery(place, end, random, { passive: true, hasSecret: s.secrets.includes(to) })] : [];
  s.expedition = { kind: 'travel', from: s.loc, to, start: now, end, events };
  record(s, 'travel', 'Переход · ' + place.name, now);
}

export function expedition(s, duration, now, random = Math.random) {
  const place = places[s.loc];
  if (!minutes.includes(duration) || !place.pool || !ready(s) || s.battle || s.expedition || s.discoveries.length) return;
  const events = Array.from({ length: duration / 5 }, (_, index) =>
    discovery(place, now + (index + 1) * 300_000, random, { passive: true, hasSecret: s.secrets.includes(s.loc) }));
  s.expedition = { kind: 'survey', from: s.loc, to: s.loc, start: now, end: now + duration * 60_000, events };
  record(s, 'travel', `Начато исследование · ${duration} мин.`, now);
}

export function collect(s, now) {
  const trip = s.expedition;
  if (!trip || now < trip.end || s.battle) return;
  s.expedition = null;
  if (trip.kind === 'travel') arrive(s, trip.to, now);
  s.discoveries.push(...trip.events);
  record(s, 'travel', `Путешествие завершено · находок ${trip.events.length}.`, now);
}

export function cancel(s, now) {
  if (!s.expedition || now >= s.expedition.end) return;
  s.expedition = null;
  record(s, 'travel', 'Путешествие прервано.', now);
}

export function survey(s, now, random = Math.random) {
  const place = places[s.loc];
  if (!place.pool || !ready(s) || s.battle || s.expedition || s.discoveries.some(event => event.loc === s.loc)) return;
  const event = discovery(place, now, random, { hasSecret: s.secrets.includes(s.loc) });
  s.discoveries.push(event);
  record(s, 'explore', 'Новая находка · ' + place.name, now);
}

export function resolve(s, index, skip, now) {
  const event = s.discoveries[index];
  if (!event || s.battle || s.expedition) return;
  if (skip) {
    s.discoveries.splice(index, 1);
    return;
  }
  const place = places[event.loc];
  if (event.loc !== s.loc && !['balls', 'money', 'potions'].includes(event.kind)) return;
  switch (event.kind) {
    case 'wild':
    case 'trail':
      if (!beginBattle(s, 'wild', [event.p], now)) return;
      break;
    case 'trainer':
      if (!beginBattle(s, 'trainer', event.foes, now)) return;
      break;
    case 'egg':
      s.eggs.push({ p: event.p, loc: event.loc, at: now });
      record(s, 'egg', 'В рюкзаке появилось найденное яйцо.', now);
      break;
    case 'secret':
      if (!s.secrets.includes(event.loc)) {
        s.secrets.push(event.loc);
        record(s, 'explore', 'Открыто укрытие · ' + place.secret, now);
      }
      break;
    case 'incident':
      s.potions++;
      record(s, 'explore', 'Ты помог путнику поднять рассыпанные припасы. Он поделился зельем.', now);
      break;
    default:
      s[event.kind] += event.amount;
      record(s, 'item', `Находка · ${{ balls: 'покеболы', potions: 'зелья', money: 'покедоллары' }[event.kind]} +${event.amount}`, now);
  }
  s.discoveries.splice(index, 1);
}

export function hatch(s, i, now) {
  const egg = s.eggs[i];
  if (!egg || now < egg.at + 15 * 60_000 || s.battle || s.expedition) return;
  const p = egg.p;
  p.lv = 1;
  p.hp = 23 + p.iv;
  p.friend = 2;
  register(s, p, 'hatch', now);
  (s.team.length < 6 ? s.team : s.box).push(p);
  s.eggs.splice(i, 1);
}
