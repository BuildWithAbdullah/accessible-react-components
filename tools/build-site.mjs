/**
 * Build the live gallery into _site.
 *
 * The gallery imports the compiled examples from build/, so run `npm run build`
 * first. esbuild bundles React, the examples and the unchanged audit modules
 * into one file, in React's production mode.
 */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}_site`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [`${root}site/gallery.tsx`],
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: `${out}/gallery.js`,
  logLevel: 'warning',
});

for (const file of ['index.html', 'gallery.css']) cpSync(`${root}site/${file}`, `${out}/${file}`);
if (existsSync(`${root}.github/assets/social.png`)) cpSync(`${root}.github/assets/social.png`, `${out}/social.png`);
console.log('Built the gallery into _site');
