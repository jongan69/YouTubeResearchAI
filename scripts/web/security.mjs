import crypto from 'node:crypto';
import net from 'node:net';

export const DEFAULT_VIDEO_HOSTS = [
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
  'vimeo.com', 'www.vimeo.com', 'player.vimeo.com',
  'media.w3.org',
  'x.com', 'www.x.com', 'twitter.com', 'www.twitter.com',
];

export const parseAllowedHosts = (value = process.env.ALLOWED_VIDEO_HOSTS) =>
  (value ? value.split(',') : DEFAULT_VIDEO_HOSTS).map((host) => host.trim().toLowerCase()).filter(Boolean);

const blockedHostname = (hostname) => {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || net.isIP(host)) return true;
  return host === 'metadata.google.internal' || host.endsWith('.internal');
};

export const validateVideoUrl = (value, {allowedHosts = parseAllowedHosts(), maxLength = 2048} = {}) => {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    return {ok: false, error: 'URL is missing or too long'};
  }
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol !== 'https:') return {ok: false, error: 'Only HTTPS video URLs are supported'};
    if (url.username || url.password || (url.port && url.port !== '443')) return {ok: false, error: 'Credentials and custom ports are not allowed'};
    if (blockedHostname(host) || !allowedHosts.includes(host)) return {ok: false, error: 'Video host is not supported'};
    return {ok: true, url: url.toString(), host};
  } catch {
    return {ok: false, error: 'Invalid video URL'};
  }
};

export const randomAccessToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
export const tokenMatches = (token, expectedHash) => {
  const actual = Buffer.from(hashToken(token), 'hex');
  const expected = Buffer.from(String(expectedHash || '').padEnd(64, '0').slice(0, 64), 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};

export const bearerToken = (req) => {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
};

export const jobToken = (req) => bearerToken(req);

export const publicJob = (job) => {
  const {_events, apiKey, accessTokenHash, errorStack, ...safe} = job;
  return safe;
};

export const createRateLimiter = ({capacity = 300, refillPerSecond = 1, now = () => Date.now()} = {}) => {
  const buckets = new Map();
  return (key) => {
    const current = now();
    let bucket = buckets.get(key);
    if (!bucket) bucket = {tokens: capacity, lastRefill: current};
    const elapsed = Math.max(0, Math.floor((current - bucket.lastRefill) / 1000));
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillPerSecond);
    if (elapsed) bucket.lastRefill = current;
    const allowed = bucket.tokens >= 1;
    if (allowed) bucket.tokens--;
    buckets.set(key, bucket);
    return {allowed, remaining: bucket.tokens, retryAfter: allowed ? 0 : 1};
  };
};

export const redactSecrets = (value) => String(value)
  .replace(/\b(?:sk|sk-ant)-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_API_KEY]')
  .replace(/\bBearer\s+[A-Za-z0-9._~-]{16,}\b/gi, 'Bearer [REDACTED]');
