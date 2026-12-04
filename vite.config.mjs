import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

// Inlines the wordmark into the startup splash, shown until React renders.
const splash = {
  name: 'theadoc-splash',
  transformIndexHtml: (html) => html.replace('<!-- theadoc-splash -->', readFileSync(new URL('src/dumb/brand/theadoc-desktop.svg', import.meta.url), 'utf8').trim()),
};

export default defineConfig({
  base: './',
  esbuild: { jsx: 'automatic' },
  plugins: [tailwindcss(), splash],
});
