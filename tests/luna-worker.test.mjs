import assert from 'node:assert/strict';
import test from 'node:test';
import { connectLuna, parseLunaCode, readLunaAccess, storeLunaAccess } from '../src/director-client.mjs';
import worker, { reserveBudget } from '../server/luna-worker.mjs';
import { scenarios } from '../tools/director-bench.mjs';

const origin = 'https://mr-om-x.github.io';
const token = 'a'.repeat(64);
const code = 'oma1.test-account.' + token;
const workerOrigin = 'https://oma-journey-director.test-account.workers.dev';
const req = (path, { bearer = token, website = origin, method = 'POST', data } = {}) =>
  new Request(workerOrigin + path, {
    method, headers: { Origin: website, Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
  });

test('one code picks Luna and survives reload without a separate settings form', async () => {
  assert.throws(() => parseLunaCode('oma1.attacker.evil.' + token));
  const store = new Map();
  const storage = {
    getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key),
  };
  const result = await connectLuna(code, async (url, init) => {
    assert.equal(url.href, workerOrigin + '/connect');
    assert.equal(init.redirect, 'error');
    return worker.fetch(req('/connect'), { GAME_ORIGIN: origin, OMA_AI_ACCESS_TOKEN: token, TIMEWEB_AI_KEY: 'fixture' });
  });
  assert.equal(result.settings.profile, 'luna');
  assert.equal(result.settings.mode, 'live');
  storeLunaAccess(storage, code);
  assert.deepEqual(readLunaAccess(storage), result);
  storeLunaAccess(storage, '');
  assert.equal(readLunaAccess(storage), null);
});

test('worker rejects other sites, wrong codes, or non-Luna requests before forwarding', async () => {
  let forwarded;
  const env = {
    GAME_ORIGIN: origin, OMA_AI_ACCESS_TOKEN: token, TIMEWEB_AI_KEY: 'fixture',
    LUNA_BUDGET: { idFromName: name => name, get: () => ({
      async fetch(url, init) {
        assert.equal(url, 'https://internal/director');
        forwarded = JSON.parse(init.body);
        return Response.json({ scenes: [] });
      },
    }) },
  };
  assert.equal((await worker.fetch(req('/connect', { website: 'https://other.example' }), env)).status, 403);
  assert.equal((await worker.fetch(req('/connect', { bearer: 'bad' }), env)).status, 401);
  const preflight = await worker.fetch(req('/director', { method: 'OPTIONS' }), env);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  const context = scenarios['rain-trail'];
  const input = { context, profile: 'luna', count: 1 };
  assert.equal((await worker.fetch(req('/director', { data: { ...input, profile: 'other' } }), env)).status, 400);
  assert.equal((await worker.fetch(req('/director', { data: { ...input, context: { ...context, ep: 99 } } }), env)).status, 400);
  assert.equal(forwarded, undefined);
  assert.equal((await worker.fetch(req('/director', { data: input }), env)).status, 200);
  assert.deepEqual(forwarded, { context, count: 1 });
});

test('quota checks request count, rolls over day and month, and fails closed on old clock', () => {
  const day = '2026-12-08';
  let balance;
  for (let i = 0; i < 12; i++) balance = reserveBudget(balance, day, 1);
  assert.equal(reserveBudget(balance, day, 1), null);
  assert.equal(reserveBudget(balance, '2026-12-07', 1), null);
  assert.deepEqual(reserveBudget(balance, '2026-12-09', 1), { day: '2026-12-09', count: 1, daily: 1, monthly: 13 });
  const monthBalance = { ...balance, monthly: 249_999_999 };
  assert.equal(reserveBudget(monthBalance, '2026-12-09', 2), null);
  assert.equal(reserveBudget(monthBalance, '2027-01-01', 2).monthly, 2);
  assert.equal(reserveBudget(undefined, day, 10_000_001), null);
});
