import { storyPrompt, validateBatch } from '../src/director-contract.mjs';

const providerURL = 'https://openrouter.ai/api/v1/chat/completions';
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function providerEndpoint(profile) {
  if (profile.provider === 'openrouter') return new URL(providerURL);
  const url = new URL(profile.url);
  if (url.username || url.password || url.search || url.hash) throw new Error('Invalid provider URL');
  if (profile.provider === 'ollama') {
    if (!loopback.has(url.hostname) || !['http:', 'https:'].includes(url.protocol) ||
        url.pathname !== '/api/chat') throw new Error('Ollama must use a loopback /api/chat endpoint');
  } else if (profile.provider !== 'openai' || url.protocol !== 'https:') {
    throw new Error('Cloud providers require HTTPS');
  }
  return url;
}

export const outputLimit = (profile, count) => count === 1 ? profile.liveOutputTokens ?? profile.outputTokens : profile.outputTokens;

export function prepare(profile, context, count) {
  const messages = storyPrompt(context, count);
  const body = { model: profile.model, messages, stream: false };
  if (profile.provider === 'ollama') {
    body.format = 'json';
    body.options = { num_predict: outputLimit(profile, count) };
    body.think = false;
  } else {
    body[profile.outputField] = outputLimit(profile, count);
    if (profile.jsonMode) body.response_format = { type: 'json_object' };
  }
  return JSON.stringify(body);
}

async function boundedJson(response) {
  if (!response.body) throw new Error('Empty upstream response');
  let size = 0;
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 131_072) throw new Error('Upstream response too large');
    text += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export async function generate(profile, context, count, body, fetcher = fetch) {
  const headers = { 'Content-Type': 'application/json' };
  if (profile.key) headers.Authorization = 'Bearer ' + profile.key;
  const response = await fetcher(providerEndpoint(profile), {
    method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('Upstream request failed');
  const data = await boundedJson(response);
  const content = profile.provider === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.length > 20_000) throw new Error('Invalid upstream completion');
  const batch = JSON.parse(content);
  if (!validateBatch(batch, context.place, context.ep, count)) throw new Error('Rejected story');
  return batch;
}
