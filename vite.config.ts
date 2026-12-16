import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/**
 * Dev only: GET /__art-list?dir=test/packs lists the files under public/<dir>,
 * so the art test page can find whatever art you drop there.
 */
function artList(): Plugin {
  return {
    name: 'art-list',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__art-list', (req, res) => {
        const pub = resolve('public');
        const dir = resolve(pub, new URL(req.url ?? '', 'http://x').searchParams.get('dir') ?? '');
        const files: string[] = [];
        const walk = (d: string) => {
          for (const name of readdirSync(d)) {
            const full = join(d, name);
            if (statSync(full).isDirectory()) walk(full);
            else files.push(relative(dir, full).split(sep).join('/'));
          }
        };
        if (dir.startsWith(pub)) {
          try {
            walk(dir);
          } catch {
            /* folder missing: empty list */
          }
        }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(files));
      });
    },
  };
}

/** The art test set in public/test/ is for the dev test page only; keep it out of the build. */
function dropTestArt(): Plugin {
  return {
    name: 'drop-test-art',
    apply: 'build',
    closeBundle: () => rmSync(resolve('dist', 'test'), { recursive: true, force: true }),
  };
}

// Relative base so the build works on GitHub Pages (any repo name) and later on itch.io.
export default defineConfig({
  base: './',
  plugins: [artList(), dropTestArt()],
});
