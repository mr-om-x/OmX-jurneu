import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { candidates, runTimeweb } from '../tools/timeweb-bench.mjs';
import { proceduralBatch } from '../src/director.mjs';
import { scenarios } from '../tools/director-bench.mjs';

test('Timeweb benchmark sends four matching contexts per model and collects usage', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'oma-timeweb-bench-'));
  const ledger = join(folder, 'six.ai-ledger.json');
  const expected = Object.values(candidates).map(([, id]) => id);
  const contexts = Object.values(scenarios);
  const seen = [];
  let index = 0;
  try {
    const report = await runTimeweb('fixture-timeweb-key', ledger, { fetcher: async (url, init) => {
      assert.equal(url.href, 'https://api.timeweb.ai/v1/chat/completions');
      assert.equal(init.headers.Authorization, 'Bearer fixture-timeweb-key');
      const body = JSON.parse(init.body);
      assert.equal(body.model, expected[Math.floor(index / 4)]);
      assert.equal(body.max_tokens ?? body.max_completion_tokens, 900);
      seen.push(body.messages);
      const current = contexts[index++ % 4];
      const content = JSON.stringify(proceduralBatch(current, 1, () => 0.2));
      return Response.json({
        model: body.model,
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 1000, completion_tokens: 400 },
      });
    } });
    assert.equal(report.runs.length, 24);
    assert.equal(report.upstream.length, 24);
    assert.ok(report.runs.every(r => r.valid));
    assert.ok(report.upstream.every(r => r.tokens.output === 400 && r.fallbacks === 0));
    for (let i = 4; i < seen.length; i += 4) assert.deepEqual(seen.slice(i, i + 4), seen.slice(0, 4));
    assert.equal(JSON.parse(await readFile(ledger, 'utf8')).count, 24);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
