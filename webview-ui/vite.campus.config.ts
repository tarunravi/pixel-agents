/**
 * bot-campus build: a read-only, static web view of Tarun's Grok bots and T3 threads,
 * drawn with the pixel-agents office engine. It reads /data.json (served by the
 * bot-campus Worker) instead of talking to a pixel-agents server, so the transport
 * is swapped for a no-op one and nothing opens a WebSocket.
 *
 *   npx vite build --config vite.campus.config.ts   →  ../dist/campus
 */
import react from '@vitejs/plugin-react';
import * as fs from 'fs';
import * as path from 'path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

import { browserMockAssetsPlugin } from './vite.config.ts';

const OUT = path.resolve(__dirname, '../dist/campus');

/** Copy only what the campus needs from public/ (the art and the font), plus campus-public/. */
function campusPublicPlugin(): Plugin {
  const copy = (from: string, to: string) => fs.cpSync(from, to, { recursive: true });
  return {
    name: 'campus-public',
    apply: 'build',
    closeBundle() {
      const pub = path.resolve(__dirname, 'public');
      for (const dir of ['floors', 'walls', 'furniture']) {
        copy(path.join(pub, 'assets', dir), path.join(OUT, 'assets', dir));
      }
      copy(path.join(pub, 'assets', 'default-layout-1.json'), path.join(OUT, 'assets', 'default-layout-1.json'));
      copy(path.join(pub, 'favicon.ico'), path.join(OUT, 'favicon.ico'));
      copy(path.resolve(__dirname, 'campus-public'), OUT);
      copy(path.resolve(__dirname, '../LICENSE'), path.join(OUT, 'LICENSE.txt'));
      // The campus build is served at /, so the entry is index.html.
      fs.renameSync(path.join(OUT, 'campus.html'), path.join(OUT, 'index.html'));
    },
  };
}

export default defineConfig({
  plugins: [react(), browserMockAssetsPlugin(), campusPublicPlugin()],
  publicDir: false,
  resolve: {
    alias: [
      {
        find: /^(\.\.?\/)+transport\/index\.js$/,
        replacement: path.resolve(__dirname, 'src/campus/noopTransport.ts'),
      },
    ],
  },
  build: {
    outDir: OUT,
    emptyOutDir: true,
    rollupOptions: { input: path.resolve(__dirname, 'campus.html') },
  },
  base: '/',
});
