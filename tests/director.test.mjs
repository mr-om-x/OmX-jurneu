import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { fresh, decode } from '../src/save.mjs';
import { execute } from '../src/engine.mjs';
import { batchCount, directorContext, proceduralBatch } from '../src/director.mjs';
import { availableActors, safeContext, validateBatch } from '../src/director-contract.mjs';
import { directorSettings, requestBatch } from '../src/director-client.mjs';
import { createDirectorProxy, proxyConfig } from '../server/director-proxy.mjs';
import { generate, prepare } from '../server/providers.mjs';

const now = 1_796_600_000_000;
const origin = 'https://player.example';
const mockToken = 'test-only-access-token-for-fake-proxy';
function started() {
  const state = fresh();
  execute(state, 'start', [495], now, () => 0.2);
  return state;
}

test('additive migration loads v0.3 saves without director state', () => {
  const old = started();
  delete old.director;
  const result = decode(JSON.stringify(old));
  assert.deepEqual(result.director, { sequence: 0, trust: {}, memory: [], thread: null });
  assert.deepEqual(result.team, old.team);
});

test('local story batches persist and choices change only narrative state', () => {
  const state = started();
  const base = structuredClone(state);
  const context = directorContext(state, now);
  const count = batchCount(state, now);
  const data = proceduralBatch(context, count, () => 0.2);
  execute(state, 'story-batch', [data, 'procedural', state.revision], now);
  const thread = state.director.thread;
  const actor = thread.queue[0].actor;
  execute(state, 'story-choice', [thread.id, 0, 0], now);
  execute(state, 'story-choice', [thread.id, 0, 0], now); // Unchanged stale choice.
  assert.equal(thread.queue.length, 2);
  assert.equal(state.director.memory.length, 1);
  assert.equal(state.director.trust[actor], 2);
  assert.equal(directorContext(state, now).memory[0].intent, 'help');
  assert.equal(state.money, base.money);
  assert.deepEqual(state.team, base.team);
  assert.deepEqual(decode(JSON.stringify(state)), state);
  execute(state, 'story-choice', [thread.id, 1, 2], now);
  assert.equal(thread.queue.length, 0);
  assert.equal(batchCount(state, now), 3);
});

test('schema rejects locked NPCs, future references, foreign fields and stale chapters', () => {
  const state = started();
  const context = directorContext(state, now);
  const data = proceduralBatch(context, 3, () => 0.2);
  assert.ok(validateBatch(data, state.loc, state.ep, 3));
  assert.equal(validateBatch({ ...data, money: 9999 }, state.loc, state.ep, 3), null);
  data.scenes[0].actor = 'lenora';
  assert.equal(validateBatch(data, state.loc, state.ep, 3), null);
  assert.equal(availableActors('nacrene', 14).lenora.label, 'Ленора');
  data.scenes[0].actor = 'ranger';
  data.scenes[0].dialogue = 'Посетим Накрин-Сити вечером.';
  assert.equal(validateBatch(data, state.loc, state.ep, 3), null);
  assert.equal(safeContext({ ...context, locationOverride: 'https://fake.example' }), null);
  assert.equal(safeContext({ ...context, place: 'nacrene' }), null);
  const valid = proceduralBatch(context, 3, () => 0.2);
  execute(state, 'story-batch', [valid, 'procedural', state.revision + 1], now);
  assert.equal(state.director.thread, null);
});

test('provider adapters send bounded JSON requests without exposing provider credentials', async () => {
  const ctx = directorContext(started(), now);
  const batch = proceduralBatch(ctx, 1, () => 0.2);
  for (const provider of ['ollama', 'openrouter', 'openai']) {
    const profile = {
      provider, model: 'sample', url: provider === 'ollama' ? 'http://localhost:11434/api/chat' : 'https://ai.example/v1/chat/completions',
      key: provider === 'ollama' ? '' : 'test-only-upstream', outputTokens: 1200, outputField: 'max_completion_tokens', jsonMode: true,
    };
    const body = prepare(profile, ctx, 1);
    const result = await generate(profile, ctx, 1, body, async (url, init) => {
      const input = JSON.parse(init.body);
      assert.equal(input.stream, false);
      assert.equal(init.redirect, 'error');
      assert.equal(input.messages.length, 2);
      const content = JSON.stringify(batch);
      if (provider === 'ollama') {
        assert.equal(input.options.num_predict, 1200);
        assert.equal(input.format, 'json');
        assert.equal(init.headers.Authorization, undefined);
        return Response.json({ message: { content } });
      }
      assert.equal(init.headers.Authorization, 'Bearer test-only-upstream');
      assert.equal(input.max_completion_tokens, 1200);
      assert.equal(input.response_format.type, 'json_object');
      if (provider === 'openrouter') assert.equal(url.host, 'openrouter.ai');
      return Response.json({ choices: [{ message: { content } }] });
    });
    assert.deepEqual(result, batch);
  }
});

test('browser client accepts HTTPS or loopback and keeps authorization out of JSON', async () => {
  assert.throws(() => directorSettings('http://example.org/director', 'demo'));
  assert.throws(() => directorSettings('https://example.org/director?key=foo', 'demo'));
  const settings = directorSettings('https://example.org/director', 'demo');
  assert.equal(await requestBatch(settings, '', {}, 1, () => assert.fail()), null);
  await requestBatch(settings, mockToken, {}, 1, async (url, init) => {
    assert.equal(url, 'https://example.org/director');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer ' + mockToken);
    assert.deepEqual(JSON.parse(init.body), { profile: 'demo', count: 1, context: {} });
    return Response.json({ error: 'unavailable' }, { status: 429 });
  });
});

test('proxy enforces auth, origin, budget, caching and durable requests/day', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oma-proxy-test-'));
  const env = {
    OMA_AI_ACCESS_TOKEN: mockToken, OMA_AI_ORIGINS: origin, OMA_AI_LEDGER: join(dir, 'test.ai-ledger.json'),
    OMA_AI_BUDGET: '0', OMA_AI_MAX_REQUESTS: '1', PROVIDER_TEST_KEY: 'test-only-provider',
    OMA_AI_MODELS: JSON.stringify({
      local: { provider: 'ollama', model: 'sample', url: 'http://127.0.0.1:11434/api/chat', inputPrice: 0, outputPrice: 0, outputTokens: 1600 },
      paid: { provider: 'openai', model: 'sample', url: 'https://ai.example/chat/completions', keyEnv: 'PROVIDER_TEST_KEY',
        inputPrice: 14, outputPrice: 52, outputTokens: 1600 },
    }),
  };
  const context = directorContext(started(), now);
  const batch = proceduralBatch(context, 1, () => 0.2);
  let calls = 0;
  let server;
  let url;
  const fetcher = async () => {
    calls++;
    return Response.json({ message: { content: JSON.stringify(batch) } });
  };
  const listen = async () => {
    server = createDirectorProxy(proxyConfig(env), { fetcher, now: () => now });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port + '/director';
  };
  const close = () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  const post = (profile, options = {}) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: options.origin ?? origin, Authorization: 'Bearer ' + (options.token ?? mockToken) },
    body: JSON.stringify({ profile, context: options.context ?? context, count: 1 }),
  });
  try {
    await listen();
    assert.equal((await post('local', { origin: 'https://other.example' })).status, 403);
    assert.equal((await post('local', { token: 'wrong' })).status, 401);
    assert.equal((await post('paid')).status, 429);
    assert.equal((await post('local', { context: { ...context, place: 'nacrene' } })).status, 400);
    const responses = await Promise.all([post('local'), post('local')]);
    assert.deepEqual(await responses[0].json(), batch);
    assert.deepEqual(await responses[1].json(), batch);
    assert.equal(calls, 1);
    assert.equal((await post('local', { context: { ...context, weather: context.weather === 'rain' ? 'fog' : 'rain' } })).status, 429);
    await close();
    await listen();
    assert.equal((await post('local')).status, 429);
    assert.equal(calls, 1);
  } finally {
    if (server?.listening) await close();
    await rm(dir, { recursive: true, force: true });
  }
});
