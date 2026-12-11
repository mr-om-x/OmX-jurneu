import { execute } from './engine.mjs';
import { context } from './journal.mjs';
import { places } from './data/region.mjs';
import { decode, fresh, key, load } from './save.mjs';
import { esc, navView, updateTimers, view } from './ui.mjs';
import { batchCount, canDirect, directorContext, proceduralBatch } from './director.mjs';
import { maxChain, validateBatch } from './director-contract.mjs';
import { connectLuna, defaults, directorSettings, readDirectorSettings, readLunaAccess, requestBatch, saveDirectorSettings, storeLunaAccess } from './director-client.mjs';

const root = document.querySelector('#app');
const nav = document.querySelector('#nav');
const announcement = document.querySelector('#announcement');
const installButton = document.querySelector('#install');
const journalButton = document.querySelector('#journal');
const ui = { page: 'world', target: null, uid: null, saveLabel: '', error: '',
  directorSettings: { ...defaults }, directorStatus: '', directorBusy: false, directorAuthorized: false, lunaConnected: false, connectingLuna: false };
let directorToken = '';
const saved = 'Прогресс сохранён на устройстве.';
let state = fresh();
let localAvailable = true;
let protectedSave = false;
let busy = false;

const announce = message => { announcement.textContent = message; };
const exclusive = action => navigator.locks ? navigator.locks.request(key, action) : action();

function persist(next) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    localAvailable = true;
    ui.saveLabel = saved;
  } catch {
    localAvailable = false;
    ui.saveLabel = 'Автосохранение недоступно. Экспортируй прогресс из дневника.';
  }
}

function landscapeSprites() {
  for (const image of root.querySelectorAll('.sprite')) {
    const hide = () => { image.hidden = true; };
    image.addEventListener('error', hide, { once: true });
    if (image.complete && !image.naturalWidth) hide();
  }
}

function render(restoreFocus = false) {
  const focused = document.activeElement?.closest('[data-action]');
  const match = restoreFocus && focused ? [focused.dataset.action, focused.dataset.args] : null;
  const feedback = ui.error || (localAvailable ? '' : ui.saveLabel);
  root.innerHTML = (feedback ? `<p class="feedback" role="status">${esc(feedback)}</p>` : '') + view(state, ui, Date.now());
  nav.hidden = !state.team.length;
  journalButton.hidden = !state.team.length;
  nav.innerHTML = state.team.length ? navView(ui.page) : '';
  landscapeSprites();
  if (match) {
    const next = [...document.querySelectorAll('[data-action]')].find(node =>
      node.dataset.action === match[0] && node.dataset.args === match[1] && !node.disabled);
    next?.focus({ preventScroll: true });
  }
}

function go(page) {
  ui.page = page;
  if (page === 'map') ui.target = state.loc;
  render();
  window.scrollTo(0, 0);
}

function reload() {
  try {
    const luna = readLunaAccess(localStorage);
    ui.directorSettings = luna?.settings ?? readDirectorSettings(localStorage);
    if (luna) {
      directorToken = luna.token;
      ui.directorAuthorized = ui.lunaConnected = true;
    }
    const result = load(localStorage);
    state = result.state;
    ui.saveLabel = saved;
    if (result.migrated) persist(state);
  } catch (error) {
    protectedSave = error.name !== 'SecurityError';
    localAvailable = protectedSave;
    ui.error = protectedSave
      ? 'Сохранение в браузере не читается. Для восстановления выбери резервный JSON.'
      : 'Хранилище браузера недоступно. Прогресс можно экспортировать в JSON.';
  }
}

async function mutate(action, args, replacement = null) {
  if (busy || (protectedSave && !replacement)) return;
  busy = true;
  const revision = state.revision;
  try {
    await exclusive(() => {
      if (!replacement && localAvailable) {
        let raw;
        try { raw = localStorage.getItem(key); } catch { localAvailable = false; }
        if (raw) {
          const latest = decode(raw);
          if (latest.revision !== revision) {
            state = latest;
            announce('Данные обновлены из другой вкладки. Повтори действие.');
            render();
            return;
          }
        }
      }
      const next = replacement ?? structuredClone(state);
      const startedBattle = Boolean(state.battle);
      const previousEntry = next.journal[0];
      if (!replacement) {
        execute(next, action, args);
        if (JSON.stringify(next) === JSON.stringify(state)) return;
      }
      next.revision = Math.max(Date.now(), revision + 1, next.revision + 1);
      persist(next);
      state = next;
      ui.error = '';
      protectedSave = false;
      if (replacement || action === 'collect' || action.startsWith('frontier-') || (!startedBattle && state.battle)) ui.page = 'world';
      if (action === 'travel' && state.loc === args[0]) ui.target = state.loc;
      const entry = replacement ? null : next.journal.slice(0, previousEntry ? next.journal.indexOf(previousEntry) : undefined)
        .find(item => ['catch', 'evolution', 'badge', 'hatch'].includes(item.kind));
      if (entry) announce(entry.text);
      render(true);
      if (entry) {
        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.textContent = entry.text;
        root.prepend(toast);
        setTimeout(() => toast.remove(), 3800);
      }
      if (!startedBattle && state.battle) window.scrollTo(0, 0);
    });
  } catch (error) {
    console.error(error);
    ui.error = 'Не удалось выполнить действие. Прогресс можно сохранить через экспорт JSON.';
    render();
  } finally {
    busy = false;
  }
}

function download(data, filename, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function configureDirector(endpoint, profile, token, mode = ui.directorSettings.mode) {
  try {
    const settings = directorSettings(endpoint, profile, mode);
    storeLunaAccess(localStorage, '');
    ui.lunaConnected = false;
    ui.directorSettings = settings;
    directorToken = ui.directorSettings.endpoint ? token : '';
    ui.directorAuthorized = Boolean(directorToken);
    saveDirectorSettings(localStorage, ui.directorSettings);
    ui.directorStatus = ui.directorAuthorized ? 'Настройки ИИ сохранены.' : 'Доступны локальные истории.';
  } catch (error) { ui.directorStatus = error.message; }
  render();
}

async function linkLuna(code) {
  if (ui.connectingLuna || ui.directorBusy) return;
  ui.connectingLuna = true;
  ui.directorStatus = '';
  render();
  try {
    const access = await connectLuna(code);
    ui.directorSettings = access.settings;
    directorToken = access.token;
    ui.directorAuthorized = ui.lunaConnected = true;
    ui.directorStatus = 'Luna подключена.';
    try { storeLunaAccess(localStorage, code); } catch {
      ui.directorStatus = 'Luna подключена на эту сессию. Браузер не сохранил код.';
    }
  } catch (error) {
    ui.directorStatus = error instanceof TypeError || ['AbortError', 'TimeoutError'].includes(error.name)
      ? 'Связь с Luna недоступна. Повтори подключение позже.' : error.message;
  } finally {
    ui.connectingLuna = false;
    render();
  }
}

async function prepareStory() {
  if (ui.directorBusy || !canDirect(state) || state.director.thread?.queue.length) return;
  const before = state.revision;
  const now = Date.now();
  const context = directorContext(state, now);
  const count = batchCount(state, now, ui.directorSettings.mode);
  const configured = Boolean(ui.directorSettings.endpoint);
  ui.directorBusy = true;
  render();
  try {
    let batch = null;
    try { batch = await requestBatch(ui.directorSettings, directorToken, context, count); } catch { /* Use a local chapter. */ }
    const valid = validateBatch(batch, context.place, context.ep, count);
    if (before !== state.revision) {
      ui.directorStatus = 'Игровой контекст изменился. Подготовь новую историю.';
      return;
    }
    ui.directorStatus = valid ? '' : configured ? 'ИИ недоступен. Подготовлена локальная история.' : '';
    await mutate('story-batch', [valid ? batch : proceduralBatch(context, count), valid ? 'ai' : 'procedural', before]);
  } finally {
    ui.directorBusy = false;
    render();
  }
}

async function route(action, args) {
  switch (action) {
    case 'page': return go(args[0]);
    case 'director-batch': return prepareStory();
    case 'story-choice': {
      const [id, step] = args;
      const active = state.director.thread;
      if (active?.id !== id || active.step !== step || !active.queue.length) return;
      await mutate(action, args);
      const next = state.director.thread;
      if (ui.page === 'director' && ui.directorSettings.mode === 'live' &&
          next?.id === id && next.step === step + 1 && next.step < maxChain && !next.queue.length) {
        return prepareStory();
      }
      return;
    }
    case 'director-local': return configureDirector('', '', '');
    case 'target':
      ui.target = args[0];
      return render(true);
    case 'details':
      ui.uid = args[0];
      return go('details');
    case 'export': return download(JSON.stringify(state, null, 2), 'oma-journey-save.json', 'application/json');
    case 'context-file': return download(context(state, places[state.loc].name), 'oma-journey-context.txt', 'text/plain');
    case 'copy': {
      const area = root.querySelector('#context');
      try {
        await navigator.clipboard.writeText(area.value);
        announce('Контекст скопирован.');
      } catch {
        area.focus();
        area.select();
      }
      return;
    }
    case 'cancel':
      if (!window.confirm('Прервать путешествие? Его находки пропадут.')) return;
      break;
  }
  await mutate(action, args);
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (button && !button.disabled) route(button.dataset.action, JSON.parse(button.dataset.args));
});
journalButton.addEventListener('click', () => go('journal'));

root.addEventListener('submit', event => {
  event.preventDefault();
  const form = new FormData(event.target);
  if (event.target.id === 'luna-form') {
    linkLuna(form.get('code'));
    return;
  }
  if (event.target.id === 'director-form') {
    const token = form.get('token') || (form.get('endpoint') === ui.directorSettings.endpoint ? directorToken : '');
    configureDirector(form.get('endpoint'), form.get('profile'), token.trim(), form.get('mode'));
  }
  if (event.target.id === 'episode-form') mutate('episode', [Number(form.get('season')), Number(form.get('episode'))]);
  if (event.target.id === 'note-form') mutate('note', [root.querySelector('#note').value]);
});

root.addEventListener('change', async event => {
  if (event.target.id !== 'import' || !event.target.files.length) return;
  try {
    const file = event.target.files[0];
    if (file.size > 16_000_000) throw new Error('Большой файл');
    const imported = decode(await file.text());
    await mutate('import', [], imported);
    announce('Сохранение импортировано.');
  } catch {
    ui.error = 'Этот файл не удалось импортировать. Текущая игра сохранена.';
    render();
  }
});

window.addEventListener('storage', event => {
  if (event.key !== key || !event.newValue || busy) return;
  try {
    const latest = decode(event.newValue);
    if (latest.revision === state.revision) return;
    const note = root.querySelector('#note')?.value;
    state = latest;
    ui.saveLabel = saved;
    protectedSave = false;
    ui.error = '';
    render();
    if (note !== undefined && root.querySelector('#note')) root.querySelector('#note').value = note;
  } catch {
    ui.error = 'Браузер получил повреждённое сохранение из другой вкладки.';
    render();
  }
});

const tick = () => updateTimers(state, root, Date.now());
setInterval(tick, 1000);
document.addEventListener('visibilitychange', tick);

let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener('click', async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  installPrompt = null;
  installButton.hidden = true;
});
window.addEventListener('appinstalled', () => { installButton.hidden = true; });
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('./sw.js').catch(console.warn);
}

await exclusive(reload);
render();
