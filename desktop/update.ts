const LATEST = 'https://api.github.com/repos/mentaldesk/open-chessame/releases/latest';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The latest release's version if it's newer than `current`, or null, including when GitHub can't be reached. */
export async function newerVersion(current: string, fetch: Fetch): Promise<string | null> {
  try {
    const res = await fetch(LATEST, { headers: { accept: 'application/vnd.github+json' } });
    if (!res.ok) return null;
    const { tag_name }: { tag_name: string } = await res.json();
    const version = tag_name.replace(/^v/, '');
    return isNewer(version, current) ? version : null;
  } catch {
    return null;
  }
}

export function isNewer(version: string, than: string): boolean {
  const parse = (v: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number);
  const [a, b] = [parse(version), parse(than)];
  if (!a || !b) return false;
  const i = a.findIndex((n, i) => n !== b[i]);
  return i >= 0 && a[i] > b[i];
}
