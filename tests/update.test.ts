import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNewer, newerVersion } from '../desktop/update.ts';

const latest = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

test('versions compare by number, part by part', () => {
  assert.equal(isNewer('0.2.0', '0.1.0'), true);
  assert.equal(isNewer('0.10.0', '0.9.3'), true);
  assert.equal(isNewer('1.0.0', '0.99.99'), true);
  assert.equal(isNewer('0.1.1', '0.1.0'), true);
  assert.equal(isNewer('0.1.0', '0.1.0'), false);
  assert.equal(isNewer('0.1.0', '0.2.0'), false);
  assert.equal(isNewer('latest', '0.1.0'), false);
});

test('a newer release is offered by its version', async () => {
  assert.equal(await newerVersion('0.1.0', latest({ tag_name: 'v0.2.0' })), '0.2.0');
});

test('the same or an older release is not offered', async () => {
  assert.equal(await newerVersion('0.2.0', latest({ tag_name: 'v0.2.0' })), null);
  assert.equal(await newerVersion('0.3.0', latest({ tag_name: 'v0.2.0' })), null);
});

test('no release is offered when GitHub fails or cannot be reached', async () => {
  assert.equal(await newerVersion('0.1.0', latest({ message: 'rate limited' }, 403)), null);
  assert.equal(await newerVersion('0.1.0', async () => { throw new TypeError('fetch failed'); }), null);
});
