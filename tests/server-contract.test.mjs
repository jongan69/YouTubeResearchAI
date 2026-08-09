import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const freePort = () => new Promise((resolve, reject) => {
  const socket = net.createServer();
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const {port} = socket.address();
    socket.close(() => resolve(port));
  });
});

test('web API enforces origin, job ownership, admin auth, and URL policy', {timeout: 15_000}, async () => {
  const port = await freePort();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytresearch-server-test-'));
  const child = spawn(process.execPath, ['scripts/web/server.mjs'], {
    cwd: path.resolve(new URL('..', import.meta.url).pathname),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
      QUEUE_CONCURRENCY: '0',
      JOB_STORE_PATH: path.join(temp, 'jobs.json'),
      ALLOWED_ORIGINS: 'https://jongan69.github.io',
      ADMIN_TOKEN: 'operator-test-token-with-enough-entropy',
    },
  });

  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try { ready = (await fetch(`${base}/api/health`)).ok; } catch {}
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, 'server should start');

    assert.equal((await fetch(`${base}/api/health`, {headers: {Origin: 'https://evil.example'}})).status, 403);
    assert.equal((await fetch(`${base}/api/jobs`, {headers: {Origin: 'https://jongan69.github.io'}})).status, 401);

    const rejected = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-API-Key': 'sk-test-not-real'},
      body: JSON.stringify({url: 'https://127.0.0.1/private'}),
    });
    assert.equal(rejected.status, 400);

    const createdResponse = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-API-Key': 'sk-test-not-real', Origin: 'https://jongan69.github.io'},
      body: JSON.stringify({url: 'https://youtu.be/dQw4w9WgXcQ'}),
    });
    assert.equal(createdResponse.status, 202);
    assert.equal(createdResponse.headers.get('access-control-allow-origin'), 'https://jongan69.github.io');
    const created = await createdResponse.json();
    assert.match(created.accessToken, /^[A-Za-z0-9_-]{40,}$/);

    assert.equal((await fetch(`${base}/api/jobs/${created.jobId}`)).status, 401);
    assert.equal((await fetch(`${base}/api/jobs/${created.jobId}/report`)).status, 401);
    assert.equal((await fetch(`${base}/api/jobs/${created.jobId}`, {headers: {Authorization: 'Bearer wrong-token'}})).status, 401);
    assert.equal((await fetch(`${base}/api/jobs/${created.jobId}/stream?token=${created.accessToken}`)).status, 401);
    const owned = await fetch(`${base}/api/jobs/${created.jobId}`, {headers: {Authorization: `Bearer ${created.accessToken}`}});
    assert.equal(owned.status, 200);
    const ownedBody = await owned.json();
    assert.equal(ownedBody.apiKey, undefined);
    assert.equal(ownedBody.accessTokenHash, undefined);

    const admin = await fetch(`${base}/api/jobs`, {headers: {Authorization: 'Bearer operator-test-token-with-enough-entropy'}});
    assert.equal(admin.status, 200);
    const jobs = await admin.json();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].accessTokenHash, undefined);
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
    fs.rmSync(temp, {recursive: true, force: true});
  }
});
