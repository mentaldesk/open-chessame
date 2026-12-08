import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextVersion, prepareChangelog } from '../desktop/prepare-release.ts';

const changelog = `# Changelog

## Unreleased

### Fixes

- Something fixed ([#9](https://github.com/mentaldesk/open-chessame/pull/9))

## 0.1.0 (2026-11-27)

The first release.
`;

test('before 1.0, a breaking change or a feature bumps the minor version, and fixes the patch', () => {
  assert.equal(nextVersion('0.1.0', '### Breaking changes\n\n- x'), '0.2.0');
  assert.equal(nextVersion('0.1.3', '### Features\n\n- x\n\n### Fixes\n\n- y'), '0.2.0');
  assert.equal(nextVersion('0.1.3', '### Fixes\n\n- y'), '0.1.4');
});

test('from 1.0, a breaking change bumps the major version', () => {
  assert.equal(nextVersion('1.4.2', '### Breaking changes\n\n- x\n\n### Features\n\n- y'), '2.0.0');
  assert.equal(nextVersion('1.4.2', '### Features\n\n- y'), '1.5.0');
});

test('Unreleased becomes the new version, under a fresh Unreleased heading', () => {
  const prepared = prepareChangelog(changelog, '0.1.0', '2026-12-04');
  assert.equal(prepared.version, '0.1.1');
  assert.match(prepared.changelog, /^# Changelog\n\n## Unreleased\n\n## 0\.1\.1 \(2026-12-04\)\n\n### Fixes\n\n- Something fixed/);
  assert.match(prepared.changelog, /\n## 0\.1\.0 \(2026-11-27\)\n\nThe first release\.\n$/);
});

test('a version given by hand wins over the one worked out', () => {
  assert.equal(prepareChangelog(changelog, '0.1.0', '2026-12-04', '1.0.0').version, '1.0.0');
  assert.throws(() => prepareChangelog(changelog, '0.1.0', '2026-12-04', 'v1.0'), /isn't a version/);
});

test('there is nothing to release when Unreleased is empty', () => {
  const empty = prepareChangelog(changelog, '0.1.0', '2026-12-04').changelog;
  assert.throws(() => prepareChangelog(empty, '0.1.1', '2026-12-05'), /Nothing is listed/);
});
