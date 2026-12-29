import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

// The interface is written in app/ and built into out/, which is what the window opens.
export default defineConfig({
  root: path.join(import.meta.dirname, 'app'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.join(import.meta.dirname, 'out'),
    emptyOutDir: true,
    target: 'chrome140',
    modulePreload: false,
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0, // the page may only load files, no data addresses
    rolldownOptions: {
      input: { index: path.join(import.meta.dirname, 'app/index.html'), stories: path.join(import.meta.dirname, 'app/stories.html') }
    }
  }
});
