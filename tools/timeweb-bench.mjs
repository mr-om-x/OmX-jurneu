import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDirectorProxy, proxyConfig } from '../server/director-proxy.mjs';
import { compare } from './director-bench.mjs';

export const candidates = {
  qwen: ['Qwen 3.5 Flash', 'dashscope/qwen3.5-flash', 14, 52],
  luna: ['GPT-6 Luna', 'openai/gpt-6-luna', 13.5, 67.5],
  haiku: ['Claude 5.5 Haiku', 'anthropic/claude-haiku-5-5', 14, 68],
  glm: ['GLM 4.7 FlashX', 'zai/glm-4.7-flashx', 10, 55],
  mimo: ['MiMo V2.6 Flash', 'xiaomi/mimo-v2.6-flash', 18.9, 37.8],
  'qwen-38': ['Qwen 3.8 Flash', 'dashscope/qwen3.8-flash', 20.25, 63.45],
};

export async function runTimeweb(key, ledger, { fetcher = fetch } = {}) {
  if (!key || !ledger) throw new Error('TIMEWEB_AI_KEY and OMA_AI_LEDGER are required');
  await mkdir(dirname(ledger), { recursive: true });
  const profiles = Object.keys(candidates);
  const models = Object.fromEntries(Object.entries(candidates).map(([alias, [, model, inputPrice, outputPrice]]) => [alias, {
    provider: 'openai', model, url: 'https://api.timeweb.ai/v1/chat/completions',
    keyEnv: 'TIMEWEB_AI_KEY', inputPrice, outputPrice, outputTokens: 900,
    outputField: alias === 'luna' ? 'max_completion_tokens' : 'max_tokens',
  }]));
  const origin = 'http://127.0.0.1';
  const token = randomBytes(32).toString('hex');
  const config = proxyConfig({
    OMA_AI_ORIGINS: origin, OMA_AI_ACCESS_TOKEN: token, OMA_AI_LEDGER: ledger,
    OMA_AI_BUDGET: '10', OMA_AI_MONTHLY_BUDGET: '10', OMA_AI_MAX_REQUESTS: '24',
    TIMEWEB_AI_KEY: key, OMA_AI_MODELS: JSON.stringify(models),
  });
  const upstream = [];
  const proxy = createDirectorProxy(config, { fetcher: async (url, init) => {
    const model = JSON.parse(init.body).model;
    const entry = { requested: model };
    upstream.push(entry);
    try {
      const response = await fetcher(url, init);
      entry.status = response.status;
      entry.fallbacks = Number(response.headers.get('x-timeweb-attempted-fallbacks') || 0);
      // Read the small successful non-stream response for usage; the proxy still validates the original response.
      if (response.ok) {
        const meter = response.clone();
        let size = 0;
        const decoder = new TextDecoder();
        let text = '';
        for await (const chunk of meter.body) {
          size += chunk.byteLength;
          if (size > 131_072) break;
          text += decoder.decode(chunk, { stream: true });
        }
        if (size <= 131_072) {
          try {
            const data = JSON.parse(text + decoder.decode());
            entry.responded = typeof data.model === 'string' ? data.model : null;
            const usage = data.usage;
            if (usage) entry.tokens = {
              input: usage.prompt_tokens, output: usage.completion_tokens,
              reasoning: usage.completion_tokens_details?.reasoning_tokens,
            };
          } catch { /* Leave malformed upstream content for the proxy to reject. */ }
        }
      }
      return response;
    } catch (error) {
      entry.failure = error.name;
      throw error;
    }
  } });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  try {
    const endpoint = 'http://127.0.0.1:' + proxy.address().port + '/director';
    return { runs: await compare({ profiles, endpoint, origin, token }), upstream };
  } finally {
    await new Promise(resolve => proxy.close(resolve));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await runTimeweb(process.env.TIMEWEB_AI_KEY, process.env.OMA_AI_LEDGER);
  console.log(JSON.stringify(report, null, 2));
  if (!report.runs.some(row => row.valid)) process.exitCode = 1;
}
