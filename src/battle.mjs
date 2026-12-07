import {
  alive, catalog, current, ensureActive, make, maxhp, moveSet, name, rand, ready, struggle,
} from './creatures.mjs';
import { places, gymTeams } from './data/region.mjs';
import { gain } from './evolution.mjs';
import { mark, record, remember } from './journal.mjs';
import { restore } from './inventory.mjs';

// Type IDs follow PokéAPI. Values cover the modern type chart, including immunities.
const strong = [[], [], [1,6,9,15,17], [2,7,12], [12,18], [4,6,9,10,13], [3,7,10,15],
  [12,14,17], [8,14], [6,15,18], [7,9,12,15], [5,6,10], [5,6,11], [3,11],
  [2,4], [3,5,12,16], [16], [8,14], [2,16,17]];
const weak = [[], [6,9], [3,4,7,14,18], [6,9,13], [4,5,6,8], [7,12], [2,5,9],
  [2,3,4,8,9,10,18], [17], [9,10,11,13], [6,10,11,16], [11,12,16], [3,4,7,9,10,12,16],
  [12,13,16], [9,14], [9,10,11,15], [9], [2,17,18], [4,9,10]];
const immune = { 1: 8, 2: 8, 4: 9, 5: 3, 8: 1, 13: 5, 14: 17, 16: 18 };
export const effect = (type, id) => catalog[id].types.reduce((value, target) =>
  value * (immune[type] === target ? 0 : strong[type].includes(target) ? 2 : weak[type].includes(target) ? 0.5 : 1), 1);

export const foe = s => s.battle?.foes[s.battle.index];
export const availableMoves = p => {
  const moves = moveSet(p.id);
  return moves.some(move => p.pp[move.id] > 0) ? moves : [struggle];
};

export function beginBattle(s, kind, foes, now, gym = null) {
  if (s.battle || s.expedition || !ready(s) || !foes.length) return false;
  ensureActive(s);
  s.battle = { kind, gym, foes, index: 0 };
  const first = foe(s);
  mark(s, first.id);
  s.steps++;
  const title = kind === 'gym' ? 'Испытание стадиона' : kind === 'trainer' ? 'Поединок с тренером' : 'Дикая встреча';
  const rare = first.shiny || ['rare', 'exceptional'].includes(first.rarity);
  record(s, rare ? 'rare' : 'battle', `${title} · ${name(first.id)}${first.shiny ? ' ✨' : ''}`, now);
  return true;
}

export function gym(s, now) {
  const number = places[s.loc].gym;
  if (!number || s.battle || s.expedition || !ready(s) || s.badges.includes(number) ||
      (number === 2 && !s.badges.includes(1))) return;
  const rule = gymTeams[number];
  beginBattle(s, 'gym', rule.team(s.starter).map((id, index) => make(id, rule.firstLevel + index * 2)), now, number);
}

function hit(s, attacker, target, move, now, random) {
  if (move.id !== 'struggle') attacker.pp[move.id]--;
  if (attacker.status === 'paralysis' && random() < 0.18) {
    record(s, 'turn', `${name(attacker.id)} не может двигаться.`, now);
    return;
  }
  const matchup = effect(move.type, target.id);
  const crit = random() < 0.0625;
  const power = 6 + attacker.lv * 0.85 + attacker.iv * 0.35 - target.lv * 0.33;
  const attackRatio = (catalog[attacker.id].stats[1] + attacker.ivs[1] + 70) /
    (catalog[target.id].stats[2] + target.ivs[2] + 70);
  const nature = attacker.nature === 1 || attacker.nature === 4 ? 1.06 : 1;
  const damage = matchup ? Math.max(1, Math.round(power * Math.sqrt(attackRatio) * nature * matchup *
    (move.type === 1 ? 0.85 : 1) * (crit ? 1.5 : 1) *
    (attacker.status === 'burn' ? 0.78 : 1) * rand(85, 115, random) / 100)) : 0;
  target.hp = Math.max(0, target.hp - damage);
  const result = !matchup ? ' · иммунитет' : crit ? ' · критический удар' : matchup > 1 ? ' · эффективно' : matchup < 1 ? ' · слабо' : '';
  record(s, 'turn', `${name(attacker.id)} · ${move.label} · ${damage} HP${result}`, now);
  if (damage && alive(target) && !target.status && move.status && random() < 0.2) {
    target.status = move.status;
    record(s, 'turn', `${name(target.id)} получает статус «${statusLabels[target.status]}».`, now);
  }
}

export const statusLabels = { burn: 'Ожог', poison: 'Отравление', paralysis: 'Паралич' };
function residual(s, p, now) {
  if (!alive(p) || !['burn', 'poison'].includes(p.status)) return;
  p.hp = Math.max(0, p.hp - Math.max(1, Math.floor(maxhp(p) / 12)));
  record(s, 'turn', `${name(p.id)} теряет HP · ${statusLabels[p.status]}`, now);
}

function lose(s, now) {
  const wasNearNacrene = ['nacrene', 'forest-edge'].includes(s.loc);
  record(s, 'loss', 'Команда выбыла. Возвращение в покецентр.', now);
  s.loc = wasNearNacrene ? 'nacrene' : 'striaton';
  if (!s.visited.includes(s.loc)) s.visited.push(s.loc);
  s.battle = null;
  restore(s);
  s.active = 0;
  s.money = Math.max(0, s.money - 100);
}

function win(s, now) {
  const battle = s.battle;
  const p = current(s);
  gain(s, p, 35 + foe(s).lv * 5, now);
  if (battle.index + 1 < battle.foes.length) {
    battle.index++;
    mark(s, foe(s).id);
    record(s, 'battle', 'Следующий соперник · ' + name(foe(s).id), now);
    ensureActive(s);
    return;
  }
  const cash = battle.kind === 'gym' ? 1500 : battle.kind === 'trainer' ? 350 : 80;
  s.money += cash;
  remember(p, 'win', s.loc, now);
  record(s, 'win', `Победа · +${cash} ₽`, now);
  if (battle.kind === 'gym') {
    s.badges.push(battle.gym);
    record(s, 'badge', `Получен значок №${battle.gym}.`, now);
  }
  s.battle = null;
  ensureActive(s);
}

function settle(s, now) {
  if (!ready(s)) {
    lose(s, now);
    return true;
  }
  if (!alive(foe(s))) {
    win(s, now);
    return true;
  }
  if (!alive(current(s))) {
    record(s, 'turn', name(current(s).id) + ' теряет сознание.', now);
    ensureActive(s);
    return true;
  }
  return false;
}

function enemyMove(s, random) {
  const f = foe(s);
  const options = availableMoves(f).filter(move => move === struggle || f.pp[move.id] > 0);
  if (s.battle.kind === 'gym' && random() < 0.7) {
    return options.sort((a, b) => effect(b.type, current(s).id) - effect(a.type, current(s).id))[0];
  }
  return options[rand(0, options.length - 1, random)];
}

function endTurn(s, now) {
  residual(s, current(s), now);
  residual(s, foe(s), now);
  settle(s, now);
}

export function counter(s, now, random = Math.random) {
  if (!s.battle) return;
  hit(s, foe(s), current(s), enemyMove(s, random), now, random);
  if (!settle(s, now)) endTurn(s, now);
}

const speed = p => (catalog[p.id].stats[5] + p.ivs[5] + p.lv * 2) * (p.status === 'paralysis' ? 0.55 : 1);

export function attack(s, id, now, random = Math.random) {
  const p = current(s), f = foe(s);
  if (!f || !alive(p)) return;
  const move = availableMoves(p).find(option => option.id === id);
  if (!move || (move !== struggle && !p.pp[id])) return;
  const other = enemyMove(s, random);
  const first = move.priority > other.priority || (move.priority === other.priority && speed(p) >= speed(f));
  if (first) hit(s, p, f, move, now, random);
  else hit(s, f, p, other, now, random);
  if (settle(s, now)) return;
  if (first) hit(s, f, p, other, now, random);
  else hit(s, p, f, move, now, random);
  if (!settle(s, now)) endTurn(s, now);
}

export function flee(s, now) {
  if (s.battle?.kind !== 'wild') return;
  s.battle = null;
  record(s, 'battle', 'Ты покинул встречу.', now);
}
