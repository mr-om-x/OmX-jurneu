import { alive, catalog, current, maxhp, moveSet, name, natures, ready, starters, typeIcons, types } from './creatures.mjs';
import { availableMoves, foe, statusLabels } from './battle.mjs';
import { stoneFor, stones } from './evolution.mjs';
import { environment, periodLabels, weatherLabels } from './environment.mjs';
import { rarityLabels } from './events.mjs';
import { isOpen, pathTime, places, region, routes } from './data/region.mjs';
import { prices } from './inventory.mjs';
import { context } from './journal.mjs';
import { minutes } from './travel.mjs';
import { canDirect, castName } from './director.mjs';
import { activeSite, canReveal, localSites, siteName, types as siteTypes, siteArt } from './frontier.mjs';
import { intents, maxChain } from './director-contract.mjs';

const weatherIcons = { clear: '☀', cloud: '☁', rain: '☂', storm: 'ϟ', fog: '≋', still: '◈', dripping: '◈' };
const regionLabel = 'Юнова';
const pages = [['world', '◈', 'Мир'], ['map', '⌖', 'Карта'], ['team', '♧', 'Команда'], ['dex', '◉', 'Покедекс'], ['bag', '▣', 'Рюкзак']];
const moneyText = amount => new Intl.NumberFormat('ru').format(amount) + ' ₽';
const dates = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
const dateText = value => value === null ? 'v0.2' : dates.format(value);
export const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const command = (action, args = []) => `data-action="${action}" data-args="${esc(JSON.stringify(args))}"`;
const btn = (label, action, args = [], { primary = false, disabled = false, cls = '' } = {}) =>
  `<button type="button" ${command(action, args)} class="${primary ? 'primary ' : ''}${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const navigation = (page, label, options) => btn(label, 'page', [page], options);

function sprite(p) {
  return `<span class="portrait"><span class="glyph" aria-hidden="true">${typeIcons[catalog[p.id].types[0]]}</span>
    <img class="sprite" alt="" draggable="false" src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${p.shiny ? 'shiny/' : ''}${p.id}.png"></span>`;
}

function tags(id) {
  return catalog[id].types.map(type => `<span class="tag type">${typeIcons[type]} ${types[type]}</span>`).join(' ');
}

function health(p) {
  return `<div class="health ${p.hp * 3 < maxhp(p) ? 'low' : ''}" aria-hidden="true"><i style="width:${p.hp / maxhp(p) * 100}%"></i></div><small>${p.hp}/${maxhp(p)} HP${p.status ? ' · ' + statusLabels[p.status] : ''}</small>`;
}

function mon(p) {
  return `<div class="mon">${sprite(p)}<div class="mon-copy">
    <strong>${p.shiny ? '✨ ' : ''}${name(p.id)}</strong><div class="tags">${tags(p.id)} <small>Ур. ${p.lv}</small></div>
    ${health(p)}</div></div>`;
}

function hero(s, now, intro = false) {
  const l = places[s.loc], e = environment(l, now);
  return `<section class="hero ${e.period} ${e.weather}" data-landscape style="--landscape:url('./assets/scenery/${l.art}.webp')">
    <div class="hero-art"></div><div class="weather-layer" aria-hidden="true"></div>
    <div class="hero-copy">
      <div class="hero-top"><span class="overline">${regionLabel} <span aria-hidden="true">/</span> ${s.visited.length === 1 ? 'Начало пути' : 'В пути'}</span>
      <span class="weather" data-weather>${weatherIcons[e.weather]} ${weatherLabels[e.weather]} · ${periodLabels[e.period]}</span></div>
      <div class="hero-title">
        <h1>${intro ? 'Твой первый спутник' : l.name}</h1>
        <p>${intro ? 'Начни своё путешествие из Страйатон-Сити.' : l.note}</p>
      </div>
    </div>
  </section>`;
}

function episodeForm(s, id = 'episode-form') {
  return `<form id="${id}" class="episode-form">
    <label>Сезон<input name="season" type="number" value="${s.season}" readonly></label>
    <label>Серия<input name="episode" type="number" min="${s.ep}" max="${region.lastEpisode}" value="${s.ep}" required></label>
    <button type="submit" ${s.ep >= region.lastEpisode ? 'disabled' : ''}>Отметить</button>
  </form>
  ${btn('Посмотрел следующую серию', 'episode', [region.season, s.ep + 1], { disabled: s.ep >= region.lastEpisode, cls: 'wide quiet' })}
  ${s.ep >= region.lastEpisode ? '<small>Открыты все главы v0.3.</small>' : ''}`;
}

function onboard(s, now) {
  return `${hero(s, now, true)}
    <section class="panel"><h2>Выбери стартового покемона</h2>
    <div class="starter-grid">${starters.map(id => `<article class="starter">
      ${sprite({ id })}<strong>${name(id)}</strong><div>${tags(id)}</div>
      ${btn('Выбрать', 'start', [id], { primary: true })}
    </article>`).join('')}</div></section>
    <section class="panel"><h2>Продолжить путешествие</h2><label for="import">Импорт сохранения JSON</label>
    <input type="file" id="import" accept=".json,application/json"></section>`;
}

const eventLabels = {
  wild: 'Следы дикого покемона', trail: 'Свежие следы в стороне от тропы', trainer: 'Тренер на маршруте',
  balls: 'Найденные покеболы', money: 'Найденные покедоллары', potions: 'Найденное зелье',
  egg: 'Яйцо в укрытии', secret: 'Скрытая тропка', incident: 'Путник просит помощи',
};
const eventActions = { wild: 'Встретить', trail: 'Пойти по следам', trainer: 'Подойти', secret: 'Осмотреть', incident: 'Помочь' };
const remote = ['balls', 'money', 'potions'];

export function timerText(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function tripCard(s, now) {
  const t = s.expedition, l = places[s.loc];
  if (t) {
    return `<section class="panel trip"><div class="split"><div><span class="overline">${t.kind === 'travel' ? 'Переход' : 'Экспедиция'}</span>
      <h2>${places[t.to].name}</h2></div><strong id="trip-timer">${timerText(t.end - now)}</strong></div>
      <progress id="trip-progress" value="${Math.max(0, Math.min(1, (now - t.start) / (t.end - t.start)))}" max="1" aria-label="Ход путешествия"></progress>
      <p class="muted">Путешествие продолжается, когда игра закрыта.</p>
      <div class="actions">${btn('Завершить', 'collect', [], { primary: true, disabled: now < t.end, cls: 'collect' })}
      ${btn('Прервать', 'cancel', [], { disabled: now >= t.end, cls: 'cancel quiet' })}</div></section>`;
  }
  if (!l.pool || s.battle) return '';
  return `<section class="panel trip"><h2>Полевое исследование</h2>
    <p class="muted">${s.discoveries.length ? 'Разбери находки, чтобы начать новую экспедицию.' : 'Отправь команду на разведку, пока смотришь серию.'}</p>
    <div class="actions three">${minutes.map(n => btn(n + ' мин', 'expedition', [n], { disabled: !ready(s) || Boolean(s.discoveries.length) })).join('')}</div></section>`;
}

function findings(s) {
  if (!s.discoveries.length) return '';
  return `<section class="panel" id="findings"><h2>Находки <span class="tag">${s.discoveries.length}</span></h2>
    ${s.discoveries.map((e, i) => {
      const far = s.loc !== e.loc && !remote.includes(e.kind);
      const disabled = Boolean(s.battle || s.expedition || far || (['wild', 'trail', 'trainer'].includes(e.kind) && !ready(s)));
      return `<article class="finding"><div><strong>${eventLabels[e.kind]}</strong><small>${places[e.loc].name}${far ? ' · вернись в эту местность' : ''}</small></div>
      <div class="actions">${btn(eventActions[e.kind] ?? 'Забрать', 'resolve', [i, false], { primary: true, disabled })}
        ${btn('Пропустить', 'resolve', [i, true], { disabled: Boolean(s.battle || s.expedition), cls: 'quiet' })}</div></article>`;
    }).join('')}</section>`;
}

function recap(s) {
  const entries = s.journal.filter(e => e.kind === 'turn' || s.battle || !['heal', 'item'].includes(e.kind)).slice(0, 4);
  if (!entries.length) return '';
  return `<section class="panel"><div class="split"><h2>${s.battle ? 'Ход боя' : 'Последние события'}</h2>
    ${navigation('journal', 'В дневник', { cls: 'quiet' })}</div>
    <ol class="entries">${entries.map(e => `<li>${esc(e.text)}</li>`).join('')}</ol></section>`;
}

function battle(s) {
  const p = current(s), f = foe(s);
  const title = { wild: 'Дикая встреча', trainer: 'Бой с тренером', gym: 'Испытание стадиона' }[s.battle.kind];
  return `<section class="panel battle">
    <div class="split"><h1>${title}</h1><span class="tag">${s.battle.index + 1}/${s.battle.foes.length}</span></div>
    <div class="arena"><div>${mon(p)}</div><div>${mon(f)}${s.battle.kind === 'wild' ? `<small class="rarity">${rarityLabels[f.rarity]}</small>` : ''}</div></div>
    <div class="actions">${availableMoves(p).map(m => btn(`${m.label}<small>${m.id === 'struggle' ? 'Без PP' : `${p.pp[m.id]}/${m.pp} PP · ${types[m.type]}`}</small>`, 'attack', [m.id], { primary: true, disabled: m.id !== 'struggle' && !p.pp[m.id] })).join('')}</div>
    <div class="actions">${s.battle.kind === 'wild' ? btn(`Покебол · ${s.balls}`, 'catch', ['balls'], { disabled: !s.balls }) +
      btn(`Супербол · ${s.greatBalls}`, 'catch', ['greatBalls'], { disabled: !s.greatBalls }) + btn('Уйти', 'flee', [], { cls: 'quiet' }) : ''}
    ${btn(`Зелье · ${s.potions}`, 'potion', [], { disabled: !s.potions || p.hp === maxhp(p) })}
    ${navigation('team', 'Сменить бойца', { disabled: s.team.filter(alive).length < 2 })}</div>
    </section>${recap(s)}`;
}

function frontierPanel(s) {
  const here = activeSite(s), sites = localSites(s);
  if (!places[s.loc].pool) return '';
  const linked = sites.filter(site => site.from === (here?.id ?? null));
  return `<section class="panel"><div class="split"><h2>${here ? 'Дальше по тропе' : 'За пределами маршрута'}</h2><span class="tag">${sites.length} открыто</span></div>
    <p class="muted">Новые места остаются на твоей карте. Исследованные события не повторяются.</p>
    ${linked.map(site => `<article class="finding"><div><strong>${esc(siteName(site))}</strong><small>${site.outcome ? 'Исследовано' : 'Неизвестное событие'}</small></div>${btn('Войти', 'frontier-enter', [site.id], {disabled: !!s.battle || !!s.expedition || !ready(s)})}</article>`).join('')}
    ${btn(here ? 'Найти продолжение тропы' : 'Свернуть с маршрута', 'frontier-reveal', [], {primary:true,disabled:!canReveal(s),cls:'wide'})}
    ${here ? btn('Вернуться назад', 'frontier-leave', [], {disabled:!!s.battle || !!s.expedition,cls:'wide quiet'}) : ''}
  </section>`;
}
function frontierWorld(s) {
  const site = activeSite(s), type = siteTypes[site.kind], p = current(s);
  return `<div class="page-head"><p>${esc(places[s.loc].name)} · разведка</p><h1>${esc(siteName(site))}</h1></div>
    <section class="panel">${siteArt(site)}<p>${esc(type.note)}</p>
    <div class="actions">${site.outcome ? '<p>Событие завершено. Место осталось на карте.</p>' : type.choices.map(([key,label]) =>
      btn(label,'frontier-resolve',[site.id,key],{primary:key===type.choices[0][0],disabled:!ready(s)||!alive(p)||(key==='aid'&&!s.potions)})).join('')}</div>
    ${!site.outcome ? '<small>Выбор необратим для этой встречи. Отдых восстанавливает HP, наблюдение развивает дружбу, помощь расходует зелье.</small>' : ''}
    </section><section class="panel"><h2>Спутник</h2>${mon(p)}</section>${frontierPanel(s)}${recap(s)}`;
}

function world(s, now) {
  if (s.battle) return battle(s);
  if (activeSite(s)) return frontierWorld(s);
  const p = current(s), l = places[s.loc], occupied = Boolean(s.expedition);
  return `${hero(s, now)}
    <div class="world-bar"><span>Сезон ${s.season} · серия ${s.ep}</span><span>🏅 ${s.badges.length}/8</span><strong>${moneyText(s.money)}</strong></div>
    <div class="world-grid"><div>
    ${s.expedition ? tripCard(s, now) : ''}
    <section class="panel"><div class="split"><h2>Активный покемон</h2>${navigation('team', 'Команда', { cls: 'quiet' })}</div>
    <button type="button" class="mon-button" ${command('details', [p.uid])}>${mon(p)}</button>
    <div class="team-strip" aria-label="Участники команды">${s.team.map(member => btn(sprite(member), 'details', [member.uid], { cls: 'avatar' + (member === p ? ' current' : '') }).replace('type="button"', `type="button" aria-label="${esc(name(member.id))}"`)).join('')}</div></section>
    <section class="panel split"><h2>Истории в пути</h2>
      ${navigation('director', s.director.thread?.queue.length ? 'Продолжить' : 'Открыть', { cls: 'quiet' })}</section>
    ${frontierPanel(s)}
    ${findings(s)}
    <section class="panel"><h2>${l.gym ? 'В городе' : 'На маршруте'}</h2><div class="actions">
      ${l.pool ? btn('Искать покемона', 'encounter', ['wild'], { primary: true, disabled: occupied || !ready(s) }) +
        btn('Осмотреть местность', 'survey', [], { disabled: occupied || !ready(s) || s.discoveries.some(e => e.loc === s.loc) }) +
        (l.trainer ? btn('Бой с тренером', 'encounter', ['trainer'], { disabled: occupied || !ready(s) }) : '') :
        btn('Испытание гима', 'gym', [], { primary: true, disabled: occupied || s.badges.includes(l.gym) || (l.gym === 2 && !s.badges.includes(1)) || !ready(s) }) +
        btn('Покецентр', 'heal', [], { disabled: occupied })}
      ${btn('Провести время', 'bond', [], { disabled: occupied || !alive(p) })}
      ${navigation('map', 'Открыть карту', { cls: 'quiet' })}</div>
      ${s.secrets.includes(s.loc) ? `<p class="muted">Открыто · ${l.secret}</p>` : ''}</section>
    ${!s.expedition ? tripCard(s, now) : ''}
    </div><div>${recap(s)}<section class="panel"><h2>Прогресс просмотра</h2>${episodeForm(s)}</section></div></div>`;
}

const biomeIcons = { town: '▥', meadow: '≋', forest: '♠', water: '≈', cave: '◆' };
const biomeNames = { town: 'Город', meadow: 'Луга', forest: 'Лес', water: 'Водоём', cave: 'Пещера' };
function map(s, target, now) {
  if (activeSite(s)) return `<div class="page-head"><h1>Местные тропы</h1><p>${esc(siteName(activeSite(s)))}</p></div>${frontierPanel(s)}<p class="muted">Вернись на основной маршрут, чтобы перейти в другой город.</p>`;
  const here = places[s.loc];
  const focused = isOpen(target, s.ep) ? places[target] : here;
  const travelMinutes = pathTime(s.loc, focused.id);
  const unlocked = Object.values(places).filter(l => isOpen(l.id, s.ep));
  const countLocked = Object.keys(places).length - unlocked.length;
  const blocked = Boolean(s.battle || s.expedition || !travelMinutes);
  return `<div class="page-head"><h1>Карта Юновы</h1><p>Сейчас · ${here.name}</p></div>
    <div class="map-board">
      <svg viewBox="0 0 100 106" preserveAspectRatio="none" class="paths" aria-hidden="true">
        <path class="waterway" d="M -2 78 Q 19 61 34 73 T 67 82 Q 90 91 103 64"/>
        ${routes.map(([a, b]) => {
          if (!isOpen(a, s.ep) || !isOpen(b, s.ep)) return '';
          const start = places[a], end = places[b];
          const link = a === s.loc || b === s.loc;
          return `<line class="${link ? 'near' : ''}" x1="${start.x}" x2="${end.x}" y1="${start.y * 1.06}" y2="${end.y * 1.06}"/>`;
        }).join('')}
      </svg>
      ${unlocked.map(l => {
        const classes = [l.id === s.loc ? 'here' : '', l.id === focused.id ? 'focused' : '', s.visited.includes(l.id) ? 'visited' : 'unvisited'].join(' ');
        return `<button type="button" ${command('target', [l.id])} class="map-node ${classes}" style="left:${l.x}%;top:${l.y}%"
          aria-label="${l.name}${l.gym ? ', гим' : ''}${l.id === s.loc ? ', здесь' : ''}" aria-pressed="${l.id === focused.id}">
          <span>${biomeIcons[l.biome]}${l.gym ? '<b aria-hidden="true">✦</b>' : ''}</span><small>${l.label}</small></button>`;
      }).join('')}
      ${countLocked ? `<span class="map-lock">◌ Закрыто · ${countLocked}</span>` : ''}
    </div>
    <div class="legend"><span>● Здесь</span><span>◉ Посещено</span><span>◌ Не исследовано</span><span>✦ Гим</span></div>
    <section class="panel"><div class="split"><h2>${focused.name}</h2><span class="tag">${biomeNames[focused.biome]}</span></div>
    <p>${focused.note}</p><small>${focused.id === here.id ? 'Ты здесь' : travelMinutes ? `Пешком · ${travelMinutes} мин.` : 'Выбери соседнюю точку, чтобы проложить путь.'}</small>
    <div class="actions">${btn('Перейти сейчас', 'travel', [focused.id, false], { primary: true, disabled: blocked })}${btn('Идти в фоне', 'travel', [focused.id, true], { disabled: blocked })}</div>
    </section>${frontierPanel(s)}${s.expedition ? tripCard(s, now) : ''}<section class="panel"><h2>Прогресс просмотра</h2>${episodeForm(s)}</section>`;
}

function team(s) {
  return `<div class="page-head"><h1>Команда</h1><p>${s.team.length}/6 спутников</p></div>
  ${s.battle ? navigation('world', 'Вернуться к бою', { primary: true, cls: 'wide' }) : ''}
  <div class="collection">${s.team.map((p, i) => {
    const key = stoneFor(p);
    return `<article class="panel member">
      <button type="button" class="mon-button" ${command('details', [p.uid])}>${mon(p)}</button>
      <div class="actions">${btn(i === s.active ? 'Активный' : 'Выбрать бойца', 'select', [i], { disabled: i === s.active || !alive(p) || Boolean(s.expedition) })}
      ${!s.battle ? btn('В бокс', 'deposit', [i], { disabled: Boolean(s.expedition) || !s.team.some((x, j) => i !== j && alive(x)), cls: 'quiet' }) : ''}
      ${!s.battle && key && s.stones[key] ? btn('Эволюция', 'stone', [i], { disabled: Boolean(s.expedition) }) : ''}</div>
    </article>`;
  }).join('')}</div>
  <section class="panel"><h2>Бокс <span class="tag">${s.box.length}</span></h2>
    ${s.box.length ? s.box.map((p, i) => `<div class="split boxed">
      <button type="button" class="mon-button" ${command('details', [p.uid])}>${mon(p)}</button>
      ${btn('В команду', 'withdraw', [i], { disabled: s.team.length >= 6 || Boolean(s.battle || s.expedition) })}</div>`).join('') :
      '<p class="muted">Сюда отправляются покемоны сверх шести.</p>'}</section>`;
}

function details(s, uid) {
  const p = [...s.team, ...s.box].find(member => member.uid === uid);
  if (!p) return team(s);
  const labels = ['HP', 'Атака', 'Защита', 'Спец. атака', 'Спец. защита', 'Скорость'];
  const gender = { female: 'Самка', male: 'Самец', none: 'Без пола' };
  return `<div class="page-head">${navigation('team', '← Команда', { cls: 'quiet' })}<h1>${name(p.id)}${p.shiny ? ' ✨' : ''}</h1></div>
    <section class="panel profile">${mon(p)}<p>Характер · ${natures[p.nature]}<br>Пол · ${gender[p.gender]}<br>
    Способность · ${esc(p.ability || '—')}<br>Дружба · ${p.friend}<br>Опыт · ${p.xp}/${p.lv * 10}</p>
    <div class="stat-grid">${labels.map((label, i) => `<div><small>${label}</small><strong>${catalog[p.id].stats[i]}</strong><small>IV ${p.ivs[i]}/31</small></div>`).join('')}</div></section>
    <section class="panel"><h2>Атаки</h2><ol class="entries">${moveSet(p.id).map(move => `<li>${move.label} · ${p.pp[move.id]}/${move.pp} PP</li>`).join('')}</ol></section>
    <section class="panel"><h2>История</h2>${p.history.length ? `<ol class="entries">${[...p.history].reverse().map(h => `<li>
      <strong>${{ catch: 'Поимка', hatch: 'Вылупление', starter: 'Первый спутник', win: 'Победа', evolution: 'Эволюция' }[h.kind] ?? 'Запись'}${h.from ? ' · ' + name(h.from) + ' → ' + name(h.species) : ''}</strong>
      <small>${places[h.place].name} · ${dateText(h.at)}</small></li>`).join('')}</ol>` : '<p class="muted">История этого спутника начнёт пополняться в v0.3.</p>'}</section>`;
}

function dex(s) {
  return `<div class="page-head"><h1>Покедекс</h1><p>Встречено ${s.seen.length} · поймано ${s.caught.length}/156</p></div>
    <div class="dex-grid">${[...new Set(s.seen)].sort((a, b) => a - b).map(id => `<article class="panel dex-entry">
      ${sprite({ id })}<small>#${id}${s.caught.includes(id) ? ' · пойман' : ''}</small><strong>${name(id)}</strong>
      <div>${tags(id)}</div></article>`).join('')}</div>`;
}

function bag(s, now) {
  const shop = places[s.loc].gym, blocked = Boolean(s.battle || s.expedition);
  const items = { balls: 'Покебол', greatBalls: 'Супербол', potions: 'Зелье', ...stones };
  return `<div class="page-head"><h1>Рюкзак</h1><p>Баланс · ${moneyText(s.money)}</p></div>
    <section class="panel"><h2>Припасы</h2><ol class="entries supplies">${Object.entries(items).map(([key, label]) => `<li class="split">
      <div><strong>${label}</strong><small>В наличии · ${s[key] ?? s.stones[key]}</small></div>
      ${shop ? btn(moneyText(prices[key]), 'buy', [key], { disabled: blocked || s.money < prices[key] }).replace('type="button"', `type="button" aria-label="Купить: ${label}, ${moneyText(prices[key])}"`) : ''}</li>`).join('')}</ol>
    ${btn('Использовать зелье', 'potion', [], { disabled: Boolean(s.expedition) || !alive(current(s)) || !s.potions || current(s).hp === maxhp(current(s)) })}</section>
    ${s.eggs.length ? `<section class="panel"><h2>Яйца</h2><ol class="entries">${s.eggs.map((egg, i) => `<li class="split">
      <div><strong>Найденное яйцо</strong><small data-egg-time="${egg.at}">${now >= egg.at + 900_000 ? 'Готово к вылуплению' : timerText(egg.at + 900_000 - now)}</small></div>
      ${btn('Открыть', 'hatch', [i], { disabled: blocked || now < egg.at + 900_000 })}</li>`).join('')}</ol></section>` : ''}
    ${findings(s)}`;
}

function directorView(s, ui) {
  const d = s.director, t = d.thread, scene = t?.queue[0];
  const away = Boolean(t?.queue.length && s.loc !== t.place);
  const blocked = !canDirect(s) || away;
  const provider = ui.directorSettings;
  return `<div class="page-head">${navigation('world', '← Мир', { cls: 'quiet' })}<h1>Истории в пути</h1>
    <p>${places[s.loc].name}</p></div>
    <section class="panel story">
      ${t?.outcome ? `<p class="story-outcome">${esc(t.outcome)}</p>` : ''}
      ${away ? `<p class="muted">Эта история ждёт тебя здесь · ${places[t.place].name}</p>` : ''}
      ${scene ? `<div class="split"><h2>${esc(scene.title)}</h2><small>Сцена ${t.step + 1}</small></div>
        <p>${esc(scene.setup)}</p><blockquote><strong>${esc(castName(scene.actor, t.place, t.ep))}</strong>
        <p>${esc(scene.dialogue)}</p></blockquote>
        <div class="actions">${scene.choices.map((choice, i) =>
          btn(esc(choice.label), 'story-choice', [t.id, t.step, i], { primary: i === 0, disabled: blocked })).join('')}</div>
        <small>${t.source === 'ai' ? 'ИИ-режиссёр' : 'Полевой рассказ'} · сцен в запасе ${t.queue.length}</small>` :
        `<h2>${t && t.step < maxChain && t.place === s.loc && t.ep === s.ep ? 'Следующая глава' : 'Новое приключение'}</h2>
        ${btn(ui.directorBusy ? 'Подготавливаю сцены…' : 'Начать историю', 'director-batch', [], {
          primary: true, disabled: blocked || ui.directorBusy, cls: 'wide',
        })}`}
      ${t ? btn('Закрыть историю', 'story-close', [t.id], { disabled: !canDirect(s) || ui.directorBusy, cls: 'wide quiet' }) : ''}
      ${ui.directorStatus ? `<p class="muted" role="status">${esc(ui.directorStatus)}</p>` : ''}
    </section>
    ${localSites(s).length ? `<section class="panel split"><div><h2>Открытые места</h2><p>${localSites(s).length} подлокаций на этом маршруте</p></div>${navigation('world', 'Исследовать', {cls:'quiet'})}</section>` : ''}
    <section class="panel"><h2>Память приключений</h2><ol class="entries">
      ${d.memory.slice(-6).reverse().map(m => `<li><strong>${esc(castName(m.actor, m.place, m.ep))} · ${intents[m.intent]}</strong>
        <small>${places[m.place].name} · серия ${m.ep}</small></li>`).join('')}
    </ol>${!d.memory.length ? '<p class="muted">Здесь появятся твои решения.</p>' : ''}</section>
    <section class="panel"><h2>Luna</h2>
      ${ui.lunaConnected ? `<p class="muted">Подключена на этом устройстве.</p>
        ${btn('Отключить Luna', 'director-local', [], { cls: 'quiet', disabled: ui.directorBusy })}` : `
      <form id="luna-form">
        <label for="luna-code">Код подключения</label>
        <input id="luna-code" name="code" type="password" maxlength="140" required autocomplete="off" autocapitalize="off" spellcheck="false">
        <button type="submit" class="wide" ${ui.connectingLuna || ui.directorBusy ? 'disabled' : ''}>
          ${ui.connectingLuna ? 'Подключаю…' : 'Подключить Luna'}
        </button>
      </form>`}
    </section>
    <details class="panel"><summary>Настройки ИИ</summary>
      <p class="muted">${provider.endpoint ? 'Выбран профиль · ' + esc(provider.profile) : 'Режим · локальные истории'}</p>
      <form id="director-form">
        <label for="director-mode">Режим повествования</label>
        <select id="director-mode" name="mode">
          <option value="batch" ${provider.mode === 'batch' ? 'selected' : ''}>Партия до трёх сцен</option>
          <option value="live" ${provider.mode === 'live' ? 'selected' : ''}>Живой режиссёр · сцена после каждого выбора</option>
        </select>
        <label for="director-endpoint">Адрес прокси</label>
        <input id="director-endpoint" name="endpoint" type="url" value="${esc(provider.endpoint)}" autocomplete="off" placeholder="https://example.org/director">
        <label for="director-profile">Имя профиля модели</label>
        <input id="director-profile" name="profile" value="${esc(provider.profile)}" maxlength="40" autocomplete="off">
        <label for="director-token">Код доступа к прокси на эту сессию</label>
        <input id="director-token" name="token" type="password" maxlength="128" autocomplete="off" placeholder="${ui.directorAuthorized ? 'Код введён' : 'Код прокси'}">
        <p class="muted">Живой режим подготавливает продолжение после решения. Прокси ограничивает дневные и месячные расходы.</p>
        <div class="actions"><button type="submit">Сохранить настройки</button>
        ${btn('Локальные истории', 'director-local', [], { cls: 'quiet' })}</div>
      </form>
    </details>`;
}

function journal(s, saveLabel) {
  return `<div class="page-head"><h1>Дневник</h1><p>${esc(saveLabel)}</p></div>
    <section class="panel"><h2>Хроника</h2><p>Посещено мест · ${s.visited.length}. Значков · ${s.badges.length}.</p>
    <ol class="entries timeline">${s.journal.filter(e => e.kind !== 'turn').map(e => `<li><strong>${esc(e.text)}</strong>
      <small>${dateText(e.at)}${e.place ? ' · ' + places[e.place].name : ''}</small></li>`).join('')}</ol></section>
    <section class="panel"><h2>Сохранение</h2>${btn('Экспорт JSON', 'export', [], { primary: true })}
    <label for="import">Импорт сохранения JSON</label><input type="file" id="import" accept=".json,application/json"></section>
    <section class="panel"><h2>Сюжет с ChatGPT</h2><label for="context">Контекст для копирования</label>
    <textarea id="context" readonly>${esc(context(s, places[s.loc].name))}</textarea>
    ${btn('Копировать контекст', 'copy')}${btn('Скачать контекст', 'context-file')}
    <form id="note-form"><label for="note">Заметки о приключении</label><textarea id="note" maxlength="12000">${esc(s.eventNote)}</textarea>
    <button type="submit">Сохранить заметку</button></form></section>
    <footer>Неофициальная фан-игра · v0.3. Данные и спрайты · <a href="https://pokeapi.co/">PokéAPI</a>.</footer>`;
}

export function view(s, ui, now) {
  if (!s.team.length) return onboard(s, now);
  switch (ui.page) {
    case 'map': return map(s, ui.target, now);
    case 'team': return team(s);
    case 'details': return details(s, ui.uid);
    case 'dex': return dex(s);
    case 'bag': return bag(s, now);
    case 'director': return directorView(s, ui);
    case 'journal': return journal(s, ui.saveLabel);
    default: return world(s, now);
  }
}

export function navView(page) {
  return `<div class="frame nav-inner">${pages.map(([id, icon, label]) => `<button type="button" ${command('page', [id])}
    ${(page === id || (id === 'team' && page === 'details')) ? 'aria-current="page"' : ''}>
    <span aria-hidden="true">${icon}</span>${label}</button>`).join('')}</div>`;
}

export function updateTimers(s, root, now) {
  const weather = root.querySelector('[data-weather]');
  if (weather) {
    const { period, weather: conditions } = environment(places[s.loc], now);
    weather.textContent = `${weatherIcons[conditions]} ${weatherLabels[conditions]} · ${periodLabels[period]}`;
    root.querySelector('[data-landscape]').className = `hero ${period} ${conditions}`;
  }
  const timer = root.querySelector('#trip-timer');
  if (s.expedition && timer) {
    const trip = s.expedition;
    timer.textContent = timerText(trip.end - now);
    root.querySelector('#trip-progress').value = Math.max(0, Math.min(1, (now - trip.start) / (trip.end - trip.start)));
    root.querySelector('.collect').disabled = now < trip.end;
    root.querySelector('.cancel').disabled = now >= trip.end;
  }
  for (const node of root.querySelectorAll('[data-egg-time]')) {
    const left = Number(node.dataset.eggTime) + 900_000 - now;
    node.textContent = left <= 0 ? 'Готово к вылуплению' : timerText(left);
    node.closest('li').querySelector('button').disabled = left > 0 || Boolean(s.battle || s.expedition);
  }
}
