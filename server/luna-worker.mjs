import { exact, maxBatch, maxChain, safeContext } from '../src/director-contract.mjs';
import { generate, outputLimit, prepare } from './providers.mjs';

const limitDay = 10_000_000;
const limitMonth = 250_000_000;
const limitRequests = 12;
const encoder = new TextEncoder();
const response = (status, value) => Response.json(value, { status });

export function reserveBudget(previous, day, cost) {
  if (previous && day < previous.day) return null;
  const today = previous?.day === day;
  const month = previous?.day.slice(0, 7) === day.slice(0, 7);
  const count = today ? previous.count : 0;
  const daily = today ? previous.daily : 0;
  const monthly = month ? previous.monthly : 0;
  if (count >= limitRequests || daily + cost > limitDay || monthly + cost > limitMonth) return null;
  return { day, count: count + 1, daily: daily + cost, monthly: monthly + cost };
}

async function readInput(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) throw new Error();
  if (!request.body) throw new Error();
  let length = 0;
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of request.body) {
    length += chunk.byteLength;
    if (length > 12_288) throw new Error();
    text += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export class LunaBudget {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.key = env.TIMEWEB_AI_KEY;
    this.pending = new Map();
    this.cached = new Map();
  }

  async fetch(request) {
    if (!this.key) return response(503, { error: 'model-not-configured' });
    const { context, count } = await request.json();
    const profile = {
      provider: 'openai', url: 'https://api.timeweb.ai/v1/chat/completions', model: 'openai/gpt-6-luna',
      key: this.key, inputPrice: 13.5, outputPrice: 67.5, outputTokens: 2400,
      liveOutputTokens: 900, outputField: 'max_completion_tokens',
    };
    const body = prepare(profile, context, count);
    const now = Date.now();
    const cached = this.cached.get(body);
    if (cached?.until > now) return response(200, cached.batch);
    if (this.pending.has(body)) {
      const { status, value } = await this.pending.get(body);
      return response(status, value);
    }
    if (this.pending.size >= 2) return response(429, { error: 'busy' });

    const cost = Math.ceil((encoder.encode(body).byteLength + 512) * profile.inputPrice +
      outputLimit(profile, count) * profile.outputPrice);
    const day = new Date(now).toISOString().slice(0, 10);
    const job = (async () => {
      const accepted = await this.storage.transaction(async txn => {
        const next = reserveBudget(await txn.get('budget'), day, cost);
        if (!next) return false;
        await txn.put('budget', next);
        return true;
      });
      if (!accepted) return { status: 429, value: { error: 'budget-limit' } };
      try {
        const batch = await generate(profile, context, count, body);
        if (this.cached.size >= 32) this.cached.delete(this.cached.keys().next().value);
        this.cached.set(body, { batch, until: now + 3_600_000 });
        return { status: 200, value: batch };
      } catch { return { status: 502, value: { error: 'story-unavailable' } }; }
    })().catch(() => ({ status: 503, value: { error: 'budget-unavailable' } }));
    this.pending.set(body, job);
    try {
      const { status, value } = await job;
      return response(status, value);
    } finally { this.pending.delete(body); }
  }
}

function authorized(request, secret) {
  if (!/^[a-f0-9]{64}$/.test(secret ?? '')) return false;
  const actual = request.headers.get('authorization') ?? '';
  const expected = 'Bearer ' + secret;
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const origin = request.headers.get('origin');
    if (!['/director', '/connect'].includes(path) || origin !== env.GAME_ORIGIN) return new Response(null, { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const send = (status, value) => Response.json(value, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return send(405, { error: 'method' });
    if (!authorized(request, env.OMA_AI_ACCESS_TOKEN)) return send(401, { error: 'unauthorized' });
    if (!env.TIMEWEB_AI_KEY) return send(503, { error: 'model-not-configured' });
    if (path === '/connect') return send(200, { profile: 'luna' });
    let input;
    try { input = await readInput(request); } catch { return send(400, { error: 'bad-request' }); }
    if (!exact(input, ['profile', 'context', 'count']) || input.profile !== 'luna') return send(400, { error: 'bad-profile' });
    const context = safeContext(input.context);
    const count = input.count;
    if (!context || !Number.isInteger(count) || count < 1 || count > Math.min(maxBatch, maxChain - context.step)) {
      return send(400, { error: 'bad-context' });
    }
    const instance = env.LUNA_BUDGET.get(env.LUNA_BUDGET.idFromName('global-budget-v1'));
    const upstream = await instance.fetch('https://internal/director', { method: 'POST', body: JSON.stringify({ context, count }) });
    return new Response(upstream.body, { status: upstream.status, headers: { ...headers, 'Content-Type': 'application/json' } });
  },
};
