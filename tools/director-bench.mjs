import { pathToFileURL } from 'node:url';
import { directorSettings } from '../src/director-client.mjs';
import { safeContext, validateBatch, storyPrompt } from '../src/director-contract.mjs';

const party = [{ id: 495, lv: 9, nature: 2 }, { id: 506, lv: 7, nature: 3 }];
const shared = { ep: 9, place: 'woodland', party, period: 'dusk', weather: 'rain', memory: [], step: 0, trust: {} };
export const scenarios = {
  'rain-trail': shared,
  'after-help': {
    ...shared, step: 1, trust: { iris: 2 },
    memory: [{ actor: 'iris', intent: 'help', theme: 'shelter', place: 'woodland', ep: 9 }],
  },
  'early-city': { ...shared, place: 'striaton', period: 'day', weather: 'clear' },
  'cave-party': {
    ...shared, place: 'wellspring', ep: 10, period: 'night', weather: 'dripping',
    party: [{ id: 527, lv: 12, nature: 0 }, { id: 501, lv: 13, nature: 1 }],
  },
};

export async function compare({ endpoint, origin, token, profiles, cases = scenarios, fetcher = fetch }) {
  if (!endpoint || !origin || !token) throw new Error('OMA_BENCH_PROXY, OMA_BENCH_ORIGIN and OMA_AI_ACCESS_TOKEN are required');
  const runs = [];
  for (const profile of profiles) {
    const target = directorSettings(endpoint, profile);
    for (const [scenario, raw] of Object.entries(cases)) {
      const context = safeContext(raw);
      if (!context) throw new Error('Invalid benchmark context');
      const start = performance.now();
      let status = 'network-error';
      let scene;
      try {
        const response = await fetcher(target.endpoint, {
          method: 'POST',
          headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile, count: 1, context }),
          redirect: 'error',
          signal: AbortSignal.timeout(25_000),
        });
        status = String(response.status);
        if (response.ok) {
          const accepted = validateBatch(await response.json(), context.place, context.ep, 1);
          if (accepted) [scene] = accepted;
          else status = 'invalid-json-contract';
        }
      } catch {
        if (status !== 'network-error') status = 'invalid-response';
      }
      runs.push({ profile, scenario, status, elapsedMs: Math.round(performance.now() - start), valid: Boolean(scene), scene });
    }
  }
  return runs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.includes('--run')) {
    console.log(JSON.stringify(Object.entries(scenarios).map(([id, context]) =>
      ({ id, messages: storyPrompt(safeContext(context), 1) })), null, 2));
  } else {
    const profiles = [...new Set(args.filter(arg => arg !== '--run'))];
    if (!profiles.length) throw new Error('Pass the configured model profile aliases');
    const runs = await compare({
      profiles, endpoint: process.env.OMA_BENCH_PROXY, origin: process.env.OMA_BENCH_ORIGIN, token: process.env.OMA_AI_ACCESS_TOKEN,
    });
    console.log(JSON.stringify(runs, null, 2));
  }
}
