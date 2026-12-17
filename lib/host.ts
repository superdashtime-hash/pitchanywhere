/** What the Android app puts in the address of the website's pages it shows, so they look the same and know who is playing. */
import { readLook, type Look } from '@/lib/look';
import type { Profiles } from '@/lib/profiles';

/** The active player comes first. */
export function hostParams(look: Look | undefined, { active, list }: Profiles): string {
  const ids = [active, ...list.map((p) => p.id).filter((id) => id !== active)];
  return `&look=${encodeURIComponent(JSON.stringify(readLook(look)))}&player=${encodeURIComponent(ids.join(','))}`;
}

export function readHost(search: string): { look?: Look; players?: string[] } {
  const q = new URLSearchParams(search);
  if (q.get('embed') !== '1') return {};
  const out: { look?: Look; players?: string[] } = {};
  const look = q.get('look');
  if (look) {
    try {
      out.look = readLook(JSON.parse(look));
    } catch {
      // Keep the page's own look.
    }
  }
  const players = (q.get('player') ?? '').split(',').filter((id) => /^[\w-]{1,60}$/.test(id));
  if (players.length) out.players = players;
  return out;
}
