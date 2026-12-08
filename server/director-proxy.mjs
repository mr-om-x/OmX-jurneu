import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { exact, maxBatch, maxChain, safeContext } from '../src/director-contract.mjs';
import { generate, outputLimit, prepare, providerEndpoint } from './providers.mjs';

const cap = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const alias = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,40}$/.test(value);
const sha = value => createHash('sha256').update(value).digest();
const ttl = 3_600_000;

function profileConfig(env) {
  const profiles = JSON.parse(env.OMA_AI_MODELS || '{}');
  const entries = Object.entries(profiles);
  if (!entries.length || entries.length > 12) throw new Error('Define 1–12 model profiles');
  return new Map(entries.map(([id, p]) => {
    if (!alias(id) || typeof p?.model !== 'string' || !p.model.trim() || p.model.length > 140 ||
        !cap(p.outputTokens, 256, 4096) || !Number.isFinite(p.inputPrice) || p.inputPrice < 0 ||
        !Number.isFinite(p.outputPrice) || p.outputPrice < 0 ||
        (p.provider !== 'ollama' && !/^[A-Z][A-Z0-9_]{0,63}$/.test(p.keyEnv ?? ''))) throw new Error('Invalid model profile');
    const key = p.provider === 'ollama' ? '' : env[p.keyEnv];
    if (p.provider !== 'ollama' && !key) throw new Error('Missing provider credential');
    if (p.provider !== 'ollama' && !p.inputPrice && !p.outputPrice && p.free !== true) {
      throw new Error('Zero-price cloud profiles must explicitly opt in to free pricing');
    }
    if (p.provider === 'openrouter' && p.free === true && !p.model.endsWith(':free')) throw new Error('Use an explicit :free model');
    const outputField = p.outputField ?? 'max_tokens';
    if (!['max_tokens', 'max_completion_tokens'].includes(outputField)) throw new Error('Invalid output limit field');
    const liveOutputTokens = p.liveOutputTokens ?? Math.min(p.outputTokens, 900);
    if (!cap(liveOutputTokens, 256, p.outputTokens)) throw new Error('Invalid single-scene output limit');
    const profile = { ...p, key, outputField, liveOutputTokens };
    providerEndpoint(profile);
    return [id, profile];
  }));
}

export function proxyConfig(env = process.env) {
  const origins = new Set((env.OMA_AI_ORIGINS ?? '').split(',').map(v => v.trim()).filter(Boolean));
  for (const origin of origins) {
    const url = new URL(origin);
    if (url.origin !== origin || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
      throw new Error('Invalid origin');
    }
  }
  const token = env.OMA_AI_ACCESS_TOKEN ?? '';
  const requests = Number(env.OMA_AI_MAX_REQUESTS ?? 12);
  const budget = Number(env.OMA_AI_BUDGET ?? 0);
  const monthly = Number(env.OMA_AI_MONTHLY_BUDGET ?? 0);
  const path = env.OMA_AI_LEDGER;
  const currency = env.OMA_AI_CURRENCY ?? 'RUB';
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token) || !origins.size || !path ||
      !/^[A-Z]{3}$/.test(currency) || !cap(requests, 1, 1_000) ||
      ![budget, monthly].every(limit => Number.isFinite(limit) && limit >= 0 && limit <= 10_000)) {
    throw new Error('Invalid proxy limits or access settings');
  }
  return {
    origins, token, requests, budget: Math.floor(budget * 1_000_000), monthly: Math.floor(monthly * 1_000_000),
    currency, path, profiles: profileConfig(env),
  };
}

function openLedger(path, now) {
  const initial = { day: '', dailySpent: 0, monthlySpent: 0, count: 0 };
  let value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : initial;
  if (exact(value, ['day', 'spent', 'count'])) {
    value = { day: value.day, dailySpent: value.spent, monthlySpent: value.spent, count: value.count };
  }
  if (!exact(value, Object.keys(initial)) || !cap(value.count, 0, 1_000_000) ||
      !cap(value.dailySpent, 0, 10_000_000_000) ||
      !cap(value.monthlySpent, value.dailySpent, 10_000_000_000) ||
      (value !== initial && (typeof value.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.day)))) {
    throw new Error('Invalid budget ledger');
  }
  return {
    reserve(cost, config) {
      const day = new Date(now()).toISOString().slice(0, 10);
      if (day < value.day) return 'ledger-unavailable';
      const count = value.day === day ? value.count : 0;
      const dailySpent = value.day === day ? value.dailySpent : 0;
      const monthlySpent = value.day.slice(0, 7) === day.slice(0, 7) ? value.monthlySpent : 0;
      if (count >= config.requests || dailySpent + cost > config.budget) return 'daily-limit';
      if (monthlySpent + cost > config.monthly) return 'monthly-limit';
      const next = { day, dailySpent: dailySpent + cost, monthlySpent: monthlySpent + cost, count: count + 1 };
      writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 });
      renameSync(path + '.tmp', path);
      value = next;
      return null;
    },
  };
}

async function readRequest(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 12_288) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function estimateReservation(profile, body, count) {
  return Math.ceil((Buffer.byteLength(body) + 512) * profile.inputPrice + outputLimit(profile, count) * profile.outputPrice);
}

export function createDirectorProxy(config, { fetcher = fetch, now = Date.now } = {}) {
  const ledger = openLedger(config.path, now);
  const cache = new Map();
  const expected = sha('Bearer ' + config.token);
  let running = 0;

  return createServer({ requestTimeout: 27_000, headersTimeout: 8_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const origin = req.headers.origin;
    if (req.url !== '/director' || !config.origins.has(origin)) return send(403, { error: 'forbidden' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      return res.writeHead(204).end();
    }
    if (req.method !== 'POST') return send(405, { error: 'method' });
    if (!timingSafeEqual(sha(req.headers.authorization ?? ''), expected)) return send(401, { error: 'unauthorized' });
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'content-type' });
    let input;
    try { input = await readRequest(req); } catch { return send(400, { error: 'bad-request' }); }
    if (!exact(input, ['context', 'count', 'profile']) || !alias(input.profile) || !cap(input.count, 1, maxBatch)) {
      return send(400, { error: 'bad-request' });
    }
    const profile = config.profiles.get(input.profile);
    const context = safeContext(input.context);
    if (!profile || !context || input.count > maxChain - context.step) return send(400, { error: 'invalid-context-or-profile' });
    const body = prepare(profile, context, input.count);
    const cacheKey = sha(input.profile + '\n' + body).toString('hex');
    const existing = cache.get(cacheKey);
    if (existing && existing.expires > now()) {
      try { return send(200, await existing.job); } catch { return send(502, { error: 'generation-failed' }); }
    }
    if (running >= 2) return send(429, { error: 'busy' });
    // One configured currency. Reserve using an upper estimate for input plus the full output allowance.
    const cost = estimateReservation(profile, body, input.count);
    try {
      const denial = ledger.reserve(cost, config);
      if (denial) return send(denial === 'ledger-unavailable' ? 503 : 429, { error: denial });
    } catch { return send(503, { error: 'ledger-unavailable' }); }
    running++;
    const job = generate(profile, context, input.count, body, fetcher);
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, { expires: now() + ttl, job });
    try { return send(200, await job); } catch {
      cache.delete(cacheKey);
      return send(502, { error: 'generation-failed' });
    } finally { running--; }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = proxyConfig();
  const port = Number(process.env.OMA_AI_PORT ?? 8787);
  createDirectorProxy(config).listen(port, '127.0.0.1', () => {
    console.log('Oma’s Journey director proxy listening on 127.0.0.1:' + port + ' (' + config.currency + ')');
  });
}
