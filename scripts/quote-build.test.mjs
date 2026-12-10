import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveConfig } from 'vite';

test('hosted build requires a real Turnstile public key and local dummy keys still work', async t => {
  const names = ['NETLIFY', 'CONTEXT', 'VITE_TURNSTILE_SITE_KEY'];
  const before = names.map(name => process.env[name]);
  t.after(() => names.forEach((name, i) => {
    if (before[i] === undefined) delete process.env[name];
    else process.env[name] = before[i];
  }));

  process.env.NETLIFY = 'true';
  process.env.CONTEXT = 'deploy-preview';
  for (const key of ['', '1x00000000000000000000AA', '2x00000000000000000000AB',
    '3x00000000000000000000FF', 'replace-with-site-key']) {
    process.env.VITE_TURNSTILE_SITE_KEY = key;
    await assert.rejects(resolveConfig({}, 'build'), /Set a real VITE_TURNSTILE_SITE_KEY/);
  }
  process.env.CONTEXT = 'production';
  process.env.VITE_TURNSTILE_SITE_KEY = '0x4AAAAAAAsynthetic-public-key';
  await resolveConfig({}, 'build');
  process.env.VITE_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
  process.env.CONTEXT = 'dev';
  await resolveConfig({}, 'build');
  delete process.env.NETLIFY;
  delete process.env.CONTEXT;
  await resolveConfig({}, 'build');
});
