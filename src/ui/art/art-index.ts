// Finds art files by naming convention (see CLAUDE.md, "Art"):
//   characters/<folder>/<mood>.<ext>, <mood>_blink.<ext>, blink.<ext>
//   backgrounds/<name>.<ext>  or  backgrounds/<name>/<layer>.<ext>  (sky, mid, front)
// Missing files are fine: callers fall back to placeholders.

const EXT = /\.(png|webp|jpe?g|svg|avif)$/i;
/** Back-to-front order of background layers; unknown names go in between, alphabetically. */
const LAYER_ORDER = ['sky', 'back', 'far', 'mid', 'middle', 'near', 'front', 'fore', 'foreground'];

export interface ArtIndex {
  /** URL of a character image, e.g. ("sam", "happy") or ("sam", "happy_blink"). */
  character(folder: string, name: string): string | undefined;
  /** URLs of a background's layers, back to front (one entry for a single image). */
  background(name: string): string[] | undefined;
}

/** Builds an index from paths relative to an art folder (e.g. "characters/sam/happy.png") and their URLs. */
export function buildIndex(files: Iterable<[relativePath: string, url: string]>): ArtIndex {
  const chars = new Map<string, Map<string, string>>();
  const singles = new Map<string, string>();
  const layered = new Map<string, Map<string, string>>();

  for (const [rel, url] of files) {
    if (!EXT.test(rel)) continue;
    const parts = rel.replace(/\\/g, '/').split('/');
    const base = parts[parts.length - 1].replace(EXT, '').toLowerCase();
    if (parts[0] === 'characters' && parts.length === 3) {
      if (!chars.has(parts[1])) chars.set(parts[1], new Map());
      chars.get(parts[1])!.set(base, url);
    } else if (parts[0] === 'backgrounds' && parts.length === 2) {
      singles.set(base, url);
    } else if (parts[0] === 'backgrounds' && parts.length === 3) {
      if (!layered.has(parts[1])) layered.set(parts[1], new Map());
      layered.get(parts[1])!.set(base, url);
    }
  }

  const rank = (n: string) => {
    const i = LAYER_ORDER.indexOf(n);
    return i < 0 ? LAYER_ORDER.indexOf('mid') + 0.5 : i;
  };

  return {
    character: (folder, name) => chars.get(folder)?.get(name.toLowerCase()),
    background(name) {
      const layers = layered.get(name);
      if (layers?.size) return [...layers.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([, u]) => u);
      const single = singles.get(name.toLowerCase()) ?? singles.get(name);
      return single ? [single] : undefined;
    },
  };
}

/** Art bundled with the stories (stories/<id>/art/...). Only URLs are collected here; images load when shown. */
const storyArt = import.meta.glob('/stories/*/art/**/*.{png,webp,jpg,jpeg,svg,avif}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export function storyArtIndex(storyId: string): ArtIndex {
  const prefix = `/stories/${storyId}/art/`;
  return buildIndex(
    Object.entries(storyArt)
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, url]) => [path.slice(prefix.length), url]),
  );
}

/** An index that finds nothing (everything becomes a placeholder). */
export const emptyIndex: ArtIndex = { character: () => undefined, background: () => undefined };
