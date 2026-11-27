import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('www/fonts', { recursive: true });
const fonts = [
  ['@fontsource/anton/files/anton-latin-400-normal.woff2', 'anton.woff2'],
  ['@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-300-normal.woff2', 'jakarta-300.woff2'],
  ['@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2', 'jakarta-400.woff2'],
  ['@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff2', 'jakarta-600.woff2'],
];
for (const [from, to] of fonts) cpSync(`node_modules/${from}`, `www/fonts/${to}`);

await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome90'],
  outfile: 'www/app.js',
});
console.log('www/ prêt');
