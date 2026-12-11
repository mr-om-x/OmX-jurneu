import { alive, current, ensureActive, make, name, ready, starters } from './creatures.mjs';
import { attack, beginBattle, counter, flee, gym } from './battle.mjs';
import { capture } from './capture.mjs';
import { evolve, useStone } from './evolution.mjs';
import { buy, heal, potion } from './inventory.mjs';
import { episode } from './anime.mjs';
import { places } from './data/region.mjs';
import { trainer, wild } from './events.mjs';
import { cancel, collect, expedition, hatch, resolve, survey, travel } from './travel.mjs';
import { record, register } from './journal.mjs';
import { activeSite, reveal, enterSite, leaveSite, resolveSite } from './frontier.mjs';
import { canDirect, chooseStory, startBatch } from './director.mjs';

export function execute(s, action, args = [], now = Date.now(), random = Math.random) {
  const [value, extra] = args;
  const p = current(s);
  if (action === 'start') {
    if (s.team.length || !starters.includes(value)) return;
    s.starter = value;
    s.team.push(make(value, 8, { random }));
    register(s, s.team[0], 'starter', now);
    return;
  }
  if (!s.team.length) return;
  if (activeSite(s) && !['frontier-reveal','frontier-enter','frontier-leave','frontier-resolve','attack','catch','flee','select','potion','note','episode','deposit','withdraw','stone','hatch'].includes(action)) return;
  switch (action) {
    case 'frontier-reveal': return reveal(s, now, random);
    case 'frontier-enter': return enterSite(s, value, now);
    case 'frontier-leave': return leaveSite(s, now);
    case 'frontier-resolve': return resolveSite(s, value, extra, now, random);
    case 'story-batch':
      if (s.revision === args[2]) startBatch(s, value, extra, now);
      return;
    case 'story-choice': return chooseStory(s, value, extra, args[2], now, random);
    case 'story-close':
      if (canDirect(s) && s.director.thread?.id === value) s.director.thread = null;
      return;
    case 'attack': return attack(s, value, now, random);
    case 'catch': return capture(s, value, now, random);
    case 'flee': return flee(s, now);
    case 'gym': return gym(s, now);
    case 'encounter': {
      const place = places[s.loc];
      if (!place.pool || s.expedition || s.battle || !ready(s)) return;
      if (value === 'trainer' && place.trainer) beginBattle(s, 'trainer', trainer(place, now, random), now);
      if (value === 'wild') beginBattle(s, 'wild', [wild(place, now, random)], now);
      return;
    }
    case 'heal': return heal(s, now);
    case 'buy': return buy(s, value, now);
    case 'potion': {
      if (potion(s, now)) counter(s, now, random);
      return;
    }
    case 'select':
      if (s.expedition || s.active === value || !alive(s.team[value])) return;
      s.active = value;
      record(s, 'team', 'Активный покемон · ' + name(current(s).id), now);
      if (s.battle) counter(s, now, random);
      return;
    case 'bond':
      if (s.battle || s.expedition || !alive(p)) return;
      p.friend++;
      record(s, 'team', 'Ты провёл время с ' + name(p.id) + '.', now);
      return evolve(s, p, now);
    case 'stone':
      if (!s.battle && !s.expedition && s.team[value]) useStone(s, s.team[value], now);
      return;
    case 'deposit':
      if (s.battle || s.expedition || !s.team[value] || !s.team.some((member, i) => i !== value && alive(member))) return;
      s.box.push(s.team.splice(value, 1)[0]);
      s.active = Math.max(0, s.team.indexOf(p));
      ensureActive(s);
      record(s, 'team', 'В бокс · ' + name(s.box.at(-1).id), now);
      return;
    case 'withdraw':
      if (s.battle || s.expedition || s.team.length >= 6 || !s.box[value]) return;
      s.team.push(s.box.splice(value, 1)[0]);
      ensureActive(s);
      record(s, 'team', 'В команду · ' + name(s.team.at(-1).id), now);
      return;
    case 'travel': return travel(s, value, extra, now, random);
    case 'survey': return survey(s, now, random);
    case 'expedition': return expedition(s, value, now, random);
    case 'collect': return collect(s, now);
    case 'cancel': return cancel(s, now);
    case 'resolve': return resolve(s, value, extra, now);
    case 'hatch': return hatch(s, value, now);
    case 'episode': return episode(s, value, extra, now);
    case 'note':
      if (typeof value === 'string') s.eventNote = value.slice(0, 12_000);
      return;
  }
}
