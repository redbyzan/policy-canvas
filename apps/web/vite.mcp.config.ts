import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/mcp-review',
    emptyOutDir: true,
    lib: {
      entry: resolve(import.meta.dirname, 'src/mcp-review.ts'),
      name: 'PolicyCanvasReview',
      formats: ['iife'],
      fileName: () => 'card.js',
    },
  },
});
