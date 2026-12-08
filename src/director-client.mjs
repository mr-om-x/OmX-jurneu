const accessKey = 'oma-journey-luna-access';
const settingsKey = 'oma-journey-director-settings';
export const defaults = { endpoint: '', profile: '', mode: 'batch' };
const local = new Set(['localhost', '127.0.0.1', '[::1]']);

export function directorSettings(endpoint, profile, mode = 'batch') {
  if (!['batch', 'live'].includes(mode)) throw new Error('Выбери режим истории.');
  if (!endpoint.trim() && !profile.trim()) return { ...defaults, mode };
  const url = new URL(endpoint.trim());
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local.has(url.hostname))) ||
    url.username || url.password || url.search || url.hash || !/^[a-zA-Z0-9-]{1,40}$/.test(profile.trim())) {
    throw new Error('Укажи HTTPS-адрес прокси без параметров и имя профиля модели.');
  }
  return { endpoint: url.href, profile: profile.trim(), mode };
}

export function readDirectorSettings(storage) {
  try {
    const s = JSON.parse(storage.getItem(settingsKey));
    return s ? directorSettings(s.endpoint, s.profile, s.mode) : { ...defaults };
  } catch { return { ...defaults }; }
}

export function saveDirectorSettings(storage, settings) {
  storage.setItem(settingsKey, JSON.stringify(settings));
}

export function parseLunaCode(code) {
  const match = /^oma1\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.([a-f0-9]{64})$/.exec(code.trim());
  if (!match) throw new Error('Проверь код подключения Luna.');
  const [, subdomain, token] = match;
  const endpoint = 'https://oma-journey-director.' + subdomain + '.workers.dev/director';
  return { settings: directorSettings(endpoint, 'luna', 'live'), token };
}

export function readLunaAccess(storage) {
  try {
    const code = storage.getItem(accessKey);
    return code ? parseLunaCode(code) : null;
  } catch { return null; }
}

export function storeLunaAccess(storage, code) {
  if (code) storage.setItem(accessKey, code.trim());
  else storage.removeItem(accessKey);
}

export async function connectLuna(code, fetcher = fetch) {
  const access = parseLunaCode(code);
  const endpoint = new URL('./connect', access.settings.endpoint);
  const response = await fetcher(endpoint, {
    method: 'POST', headers: { Authorization: 'Bearer ' + access.token },
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 401) throw new Error('Этот код доступа недействителен.');
  if (!response.ok || (await response.json()).profile !== 'luna') throw new Error('Luna сейчас недоступна.');
  return access;
}

export async function requestBatch(settings, token, context, count, fetcher = fetch) {
  if (!settings.endpoint || !token) return null;
  const response = await fetcher(settings.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ profile: settings.profile, count, context }),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) return null;
  return response.json();
}
