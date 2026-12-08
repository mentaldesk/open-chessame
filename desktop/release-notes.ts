/** Prints the notes for the release in package.json: its CHANGELOG.md section, then desktop/release-notes.md. */
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);

export function changelogSection(changelog: string, version: string): string {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line === `## ${version}` || line.startsWith(`## ${version} `));
  if (start < 0) throw new Error(`CHANGELOG.md has no section for ${version}`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

export function releaseDate(changelog: string, version: string): string | null {
  const heading = changelog.split('\n').find((line) => line.startsWith(`## ${version} (`));
  return heading?.match(/\((\d{4}-\d{2}-\d{2})\)$/)?.[1] ?? null;
}

export function releaseNotes(version: string): string {
  const changelog = readFileSync(new URL('CHANGELOG.md', root), 'utf8');
  const install = readFileSync(new URL('desktop/release-notes.md', root), 'utf8');
  return `## What's new\n\n${changelogSection(changelog, version)}\n\n${install}`;
}

if (import.meta.main) {
  const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  process.stdout.write(releaseNotes(version));
}
