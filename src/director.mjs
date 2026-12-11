import { uid, rand } from './creatures.mjs';
import { availableActors, intents, maxBatch, maxChain, safeContext, validateBatch } from './director-contract.mjs';
import { environment } from './environment.mjs';
import { places } from './data/region.mjs';
import { activeSite, reveal } from './frontier.mjs';
import { record } from './journal.mjs';

export const freshDirector = () => ({ sequence: 0, trust: {}, memory: [], thread: null });
export const castName = (actor, loc, ep) => availableActors(loc, ep)[actor]?.label ?? 'Путник';

export function directorContext(s, now = Date.now()) {
  const cast = availableActors(s.loc, s.ep);
  const { weather, period } = environment(places[s.loc], now);
  const thread = s.director.thread;
  return {
    ep: s.ep, place: s.loc, weather, period,
    party: s.team.map((p, index) => ({ p, lead: index === s.active }))
      .sort((a, b) => Number(b.lead) - Number(a.lead))
      .map(({ p }) => ({ id: p.id, lv: p.lv, nature: p.nature })),
    memory: s.director.memory.slice(-6),
    step: thread && thread.place === s.loc && thread.ep === s.ep && thread.step < maxChain ? thread.step : 0,
    trust: Object.fromEntries(Object.keys(cast).map(id => [id, s.director.trust[id] ?? 0])),
  };
}

const stories = [
  { theme: 'tracks', titles: ['След под обочиной', 'Тонкая полоска земли', 'Отпечатки на склоне'], setup: 'На краю тропы заметны сходящиеся следы. Спутник останавливается и смотрит туда же.', dialogue: 'Похоже, здесь кто-то сворачивал с дороги. Как думаешь, что его привлекло?' },
  { theme: 'shelter', titles: ['Укрытие на привале', 'Сухой уголок', 'Знак у навеса'], setup: 'У тропы есть место, где можно переждать непогоду. Рядом кто-то оставил перевёрнутый указатель.', dialogue: 'Если вернуть указатель на место, следующим путникам будет легче найти укрытие.' },
  { theme: 'errand', titles: ['Забытый маршрут', 'Нарисованная стрелка', 'Нужное направление'], setup: 'Путник сверяется с эскизом дороги и примеряет его к знакомым ориентирам.', dialogue: 'Поможешь понять, какая отметка на схеме относится к этой развилке?' },
  { theme: 'training', titles: ['Тихая тренировка', 'Равновесие на тропе', 'Урок внимательности'], setup: 'Один из твоих спутников проверяет лапой камень у дороги и ждёт твоей реакции.', dialogue: 'Посмотри, как он выбирает опору. Можем вместе придумать для него маленькое упражнение.' },
  { theme: 'conversation', titles: ['Встреча у поворота', 'Небольшая передышка', 'Гость на тропе'], setup: 'Знакомая фигура выходит на тропу и приветствует твою команду.', dialogue: 'Есть минутка? Хочется узнать, что тебе больше всего запомнилось на этом участке.' },
];
const results = {
  help: 'Вы разбираетесь в ситуации вместе. Теперь собеседник готов поделиться своими наблюдениями.',
  observe: 'Ты замечаешь маленькую деталь. У следующего разговора появляется новая тема.',
  ask: 'Собеседник объясняет свою догадку. Вы решаете проверить её при следующей возможности.',
  leave: 'Ты прощаешься и продолжаешь свой путь. Эта история заканчивается здесь.',
};

export function proceduralBatch(context, count, random = Math.random) {
  const remaining = [...stories];
  const cast = Object.keys(availableActors(context.place, context.ep));
  const trusted = [...cast].sort((a, b) => (context.trust[b] ?? 0) - (context.trust[a] ?? 0))[0];
  const successor = context.memory.at(-1)?.intent;
  return { scenes: Array.from({ length: count }, (_, i) => {
    const wet = ['rain', 'storm', 'dripping'].includes(context.weather);
    const shelter = wet && i === 0 ? remaining.findIndex(story => story.theme === 'shelter') : -1;
    const training = successor === 'observe' && i === 0 ? remaining.findIndex(story => story.theme === 'training') : -1;
    const index = shelter >= 0 ? shelter : training >= 0 ? training : rand(0, remaining.length - 1, random);
    const [story] = remaining.splice(index, 1);
    const actor = i === 0 && context.step > 0 ? trusted : cast[rand(0, cast.length - 1, random)];
    const welcome = context.trust[actor] >= 2 ? 'Хорошо снова увидеть тебя. ' : '';
    return {
      title: story.titles[rand(0, story.titles.length - 1, random)], setup: story.setup, dialogue: welcome + story.dialogue,
      actor, theme: story.theme,
      choices: ['help', i % 2 ? 'ask' : 'observe', 'leave'].map(intent => ({ intent, label: intents[intent], result: results[intent] })),
    };
  }) };
}

export function canDirect(s) {
  return Boolean(s.team.length && !s.battle && !s.expedition && !activeSite(s));
}

export function batchCount(s, now, mode = 'batch') {
  return Math.min(mode === 'live' ? 1 : maxBatch, maxChain - directorContext(s, now).step);
}

export function startBatch(s, batch, source, now) {
  if (!canDirect(s) || !['ai', 'procedural'].includes(source)) return;
  const d = s.director;
  const context = safeContext(directorContext(s, now));
  if (!context) return;
  const old = d.thread;
  if (old?.queue.length) return;
  const count = batch?.scenes?.length;
  if (!Number.isInteger(count) || count < 1 || count > batchCount(s, now)) return;
  const scenes = validateBatch(batch, s.loc, s.ep, count);
  if (!scenes) return;
  const continuing = old?.place === s.loc && old.ep === s.ep && old.step < maxChain;
  d.thread = {
    id: continuing ? old.id : uid(), source, place: s.loc, ep: s.ep,
    step: continuing ? old.step : 0, queue: structuredClone(scenes), outcome: continuing ? old.outcome : '',
  };
  d.sequence = Math.min(1_000_000, d.sequence + 1);
}

export function chooseStory(s, threadId, step, choiceIndex, now, random = Math.random) {
  const d = s.director;
  const thread = d.thread;
  if (!canDirect(s) || !thread || thread.id !== threadId || thread.step !== step || s.loc !== thread.place ||
      !Number.isInteger(choiceIndex)) return;
  const scene = thread.queue[0];
  const choice = scene?.choices[choiceIndex];
  if (!choice) return;
  d.memory.push({ actor: scene.actor, intent: choice.intent, theme: scene.theme, place: thread.place, ep: thread.ep });
  if (d.memory.length > 32) d.memory.shift();
  const delta = choice.intent === 'help' ? 2 : choice.intent === 'leave' ? -1 : 1;
  d.trust[scene.actor] = Math.max(-5, Math.min(5, (d.trust[scene.actor] ?? 0) + delta));
  thread.step++;
  thread.outcome = choice.result;
  thread.queue.shift();
  if (choice.intent === 'leave') {
    thread.queue = [];
    thread.step = maxChain;
  }
  record(s, 'story', `${scene.title} · ${choice.label}`, now);
  if (['tracks','shelter'].includes(scene.theme) && choice.intent !== 'leave') reveal(s, now, random, scene.theme);
}
