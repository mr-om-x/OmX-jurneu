import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fresh } from '../src/save.mjs';
import { make } from '../src/creatures.mjs';
import { execute } from '../src/engine.mjs';
import { batchCount, directorContext, proceduralBatch } from '../src/director.mjs';
import { safeContext, storyPrompt } from '../src/director-contract.mjs';
import { createDirectorProxy, estimateReservation, proxyConfig } from '../server/director-proxy.mjs';
import { prepare } from '../server/providers.mjs';
import { compare, scenarios } from '../tools/director-bench.mjs';

test('live continuation uses the previous decision and active companion', () => {
  const now = Date.UTC(2026, 11, 8);
  const s = fresh();
  execute(s, 'start', [495], now, () => 0.2);
  s.team.push(make(506, 7));
  execute(s, 'select', [1], now);
  assert.equal(batchCount(s, now, 'live'), 1);
  const first = proceduralBatch(directorContext(s, now), 1, () => 0.2);
  execute(s, 'story-batch', [first, 'ai', s.revision], now);
  const id = s.director.thread.id;
  execute(s, 'story-choice', [id, 0, 0], now);
  const after = safeContext(directorContext(s, now));
  const prompt = JSON.parse(storyPrompt(after, 1)[1].content);
  assert.equal(prompt.context.step, 1);
  assert.equal(after.party[0].id, 506);
  assert.equal(prompt.context.recentChoices.help, 1);
  assert.equal(prompt.context.memory[0].actor, first.scenes[0].actor);
  const next = proceduralBatch(after, 1, () => 0.4);
  execute(s, 'story-batch', [next, 'ai', s.revision], now);
  assert.equal(s.director.thread.id, id);
  assert.equal(s.director.thread.queue.length, 1);
  assert.equal(s.money, 3000);
});

test('monthly reserve survives restarts and resets when the UTC month changes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'oma-budget-'));
  const path = join(directory, 'proxy.ai-ledger.json');
  const origin = 'https://player.example';
  const token = 'test-only-proxy-code-monthly-budget';
  const context = safeContext(scenarios['rain-trail']);
  const model = {
    provider: 'openai', model: 'fixture', url: 'https://models.example/chat/completions', keyEnv: 'FAKE_KEY',
    inputPrice: 0, outputPrice: 10, outputTokens: 2400, liveOutputTokens: 600,
  };
  const env = {
    OMA_AI_ORIGINS: origin, OMA_AI_ACCESS_TOKEN: token, OMA_AI_LEDGER: path,
    OMA_AI_BUDGET: '0.03', OMA_AI_MONTHLY_BUDGET: '0.012', OMA_AI_MAX_REQUESTS: '5', FAKE_KEY: 'fixture-key',
    OMA_AI_MODELS: JSON.stringify({ fixture: model }),
  };
  const configured = proxyConfig(env);
  const profile = configured.profiles.get('fixture');
  assert.equal(estimateReservation(profile, prepare(profile, context, 1), 1), 6000);
  assert.equal(estimateReservation(profile, prepare(profile, context, 3), 3), 24000);
  // The old daily ledger has one known 0.006-unit reservation.
  await writeFile(path, JSON.stringify({ day: '2026-12-07', spent: 6000, count: 1 }));

  let time = Date.UTC(2026, 11, 8);
  let server;
  let url;
  let billed = 0;
  const fetcher = async (_, request) => {
    assert.equal(JSON.parse(request.body).max_tokens, 600);
    billed++;
    return Response.json({ choices: [{ message: { content: JSON.stringify(proceduralBatch(context, 1, () => 0.2)) } }] });
  };
  async function listen() {
    server = createDirectorProxy(configured, { now: () => time, fetcher });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port + '/director';
  }
  const close = () => new Promise(resolve => server.close(resolve));
  const post = (weather = context.weather) => fetch(url, {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: 'fixture', count: 1, context: { ...context, weather } }),
  });
  try {
    await listen();
    assert.equal((await post()).status, 200);
    assert.equal((await post()).status, 200); // Cached requests do not reserve twice.
    await close();
    time = Date.UTC(2026, 11, 9);
    await listen();
    const denied = await post('fog');
    assert.equal(denied.status, 429);
    assert.deepEqual(await denied.json(), { error: 'monthly-limit' });
    assert.equal(billed, 1);
    time = Date.UTC(2027, 0, 1);
    assert.equal((await post()).status, 200);
    assert.equal(billed, 2);
  } finally {
    if (server?.listening) await close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('benchmark sends identical contexts to every selected profile', async () => {
  const received = [];
  const results = await compare({
    endpoint: 'https://proxy.example/director', origin: 'https://player.example', token: 'mock-test',
    profiles: ['qwen', 'luna'],
    fetcher: async (_, options) => {
      const request = JSON.parse(options.body);
      received.push(request);
      return Response.json(proceduralBatch(request.context, request.count, () => 0.25));
    },
  });
  const size = Object.keys(scenarios).length;
  assert.equal(results.length, size * 2);
  assert.ok(results.every(row => row.valid));
  assert.deepEqual(received.slice(0, size).map(r => r.context), received.slice(size).map(r => r.context));
});
