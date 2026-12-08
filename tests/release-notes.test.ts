import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { changelogSection, releaseDate, releaseNotes } from '../desktop/release-notes.ts';

const changelog = `# Changelog

## Unreleased

### Fixes

- Not yet ([#9](https://github.com/mentaldesk/open-chessame/pull/9))

## 0.2.0 (2026-12-04)

### Features

- Something new ([#7](https://github.com/mentaldesk/open-chessame/pull/7))

## 0.1.0 (2026-11-27)

The first release.
`;

test('a section runs from its heading to the next version', () => {
  assert.equal(changelogSection(changelog, '0.2.0'), '### Features\n\n- Something new ([#7](https://github.com/mentaldesk/open-chessame/pull/7))');
});

test('the last section runs to the end of the changelog', () => {
  assert.equal(changelogSection(changelog, '0.1.0'), 'The first release.');
});

test('a version matches only its own heading', () => {
  assert.throws(() => changelogSection(changelog, '0.2'), /no section for 0\.2/);
});

test('a release date comes from its version heading', () => {
  assert.equal(releaseDate(changelog, '0.2.0'), '2026-12-04');
  assert.equal(releaseDate(changelog, '0.1.0'), '2026-11-27');
  assert.equal(releaseDate(changelog, '0.2'), null);
  assert.equal(releaseDate(changelog, '0.3.0'), null);
});

test('CHANGELOG.md has a section for the version in package.json', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const notes = releaseNotes(version);
  assert.match(notes, /^## What's new\n\n/);
  assert.match(notes, /## Downloads/);
  assert.match(releaseDate(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version) ?? '', /^\d{4}-\d{2}-\d{2}$/);
});
