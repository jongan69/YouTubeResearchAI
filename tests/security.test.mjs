import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseArgs} from '../scripts/lib.mjs';
import {buildConfig} from '../scripts/ai-config.mjs';
import {
  createRateLimiter, hashToken, publicJob, redactSecrets,
  tokenMatches, validateVideoUrl,
} from '../scripts/web/security.mjs';

test('CLI arguments parse flags, values, and numeric-looking values consistently', () => {
  const args = parseArgs(['--research', '--max-sources', '7', '--ai-provider', 'anthropic']);
  assert.equal(args.research, true);
  assert.equal(args['max-sources'], '7');
  assert.equal(args['ai-provider'], 'anthropic');
});

test('provider selection honors the CLI before the environment', () => {
  const before = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'google';
  try { assert.equal(buildConfig({'ai-provider': 'anthropic'}).aiProvider, 'anthropic'); }
  finally { if (before === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = before; }
});

test('public beta accepts allowlisted videos and rejects SSRF destinations', () => {
  assert.equal(validateVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').ok, true);
  assert.equal(validateVideoUrl('https://media.w3.org/2010/05/sintel/trailer.mp4').ok, true);
  for (const url of [
    'http://www.youtube.com/watch?v=x',
    'https://localhost/video',
    'https://127.0.0.1/video',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://youtube.com.evil.example/video',
    'https://user:pass@youtube.com/video',
  ]) assert.equal(validateVideoUrl(url).ok, false, url);
});

test('two job tokens cannot authorize each other and hashes are not public', () => {
  const a = 'A'.repeat(43), b = 'B'.repeat(43);
  const job = {id: 'job-a', accessTokenHash: hashToken(a), apiKey: 'sk-secret12345678', _events: [], result: {reportMarkdown: '# Report', references: []}};
  assert.equal(tokenMatches(a, job.accessTokenHash), true);
  assert.equal(tokenMatches(b, job.accessTokenHash), false);
  const safe = publicJob(job);
  assert.equal(safe.apiKey, undefined);
  assert.equal(safe.accessTokenHash, undefined);
  assert.equal(typeof safe.result.reportMarkdown, 'string');
  assert.ok(Array.isArray(safe.result.references));
});

test('rate limiting consumes capacity and refills with time', () => {
  let time = 0;
  const limit = createRateLimiter({capacity: 2, refillPerSecond: 1, now: () => time});
  assert.equal(limit('client').allowed, true);
  assert.equal(limit('client').allowed, true);
  assert.equal(limit('client').allowed, false);
  time = 1000;
  assert.equal(limit('client').allowed, true);
});

test('secret redaction removes provider keys and bearer tokens from errors', () => {
  const clean = redactSecrets('failed sk-live-abcdefghijklmnopqrstuvwxyz Authorization: Bearer abcdefghijklmnopqrstuvwxyz123');
  assert.doesNotMatch(clean, /sk-live|abcdefghijklmnopqrstuvwxyz123/);
  assert.match(clean, /REDACTED/);
});

test('public beta copy requires BYOK and exposes privacy, terms, and support', () => {
  const home = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(home, /Bring your own API key/i);
  assert.match(home, /held in memory only/i);
  assert.doesNotMatch(home, /10 free reports|API key — optional|never sent to us/i);
  for (const route of ['privacy', 'terms', 'support']) {
    assert.match(home, new RegExp(`href="${route}/"`));
    assert.ok(fs.existsSync(new URL(`../docs/${route}/index.html`, import.meta.url)));
  }
  const privacy = fs.readFileSync(new URL('../docs/privacy/index.html', import.meta.url), 'utf8');
  assert.match(privacy, /24 hours/i);
});
