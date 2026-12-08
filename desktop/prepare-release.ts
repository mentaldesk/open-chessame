/** Gives CHANGELOG.md's Unreleased section a version and today's date, sets it in package.json, and prints it. */
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);

/** The next version, by the rules in AGENTS.md#versions. */
export function nextVersion(current: string, unreleased: string): string {
  const [major, minor, patch] = current.split('.').map(Number);
  const has = (heading: string) => new RegExp(`^### ${heading}$`, 'm').test(unreleased);
  if (has('Breaking changes') && major >= 1) return `${major + 1}.0.0`;
  if (has('Breaking changes') || has('Features')) return `${major}.${minor + 1}.0`;
  if (has('Fixes')) return `${major}.${minor}.${patch + 1}`;
  throw new Error('Unreleased has no Breaking changes, Features or Fixes, so give the version to release');
}

export function prepareChangelog(changelog: string, current: string, date: string, version?: string) {
  const lines = changelog.split('\n');
  const start = lines.indexOf('## Unreleased');
  if (start < 0) throw new Error('CHANGELOG.md has no ## Unreleased section');
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  const unreleased = lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
  if (!unreleased.trim()) throw new Error('Nothing is listed under ## Unreleased');
  if (version && !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} isn't a version like 1.2.3`);
  version ||= nextVersion(current, unreleased);
  lines.splice(start, 1, '## Unreleased', '', `## ${version} (${date})`);
  return { version, changelog: lines.join('\n') };
}

if (import.meta.main) {
  const changelogFile = new URL('CHANGELOG.md', root);
  const packageFile = new URL('package.json', root);
  const pkg = readFileSync(packageFile, 'utf8');
  const date = new Date().toISOString().slice(0, 10);
  const { version, changelog } = prepareChangelog(readFileSync(changelogFile, 'utf8'), JSON.parse(pkg).version, date, process.argv[2]);
  writeFileSync(changelogFile, changelog);
  writeFileSync(packageFile, pkg.replace(/("version":\s*")[^"]+"/, `$1${version}"`));
  process.stdout.write(version);
}
