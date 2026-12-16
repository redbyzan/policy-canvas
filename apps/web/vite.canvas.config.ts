import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Single ES module served as /canvas-react/canvas.js; isolated from review-pilot and MCP output.
export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  plugins: [react()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/canvas',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/canvas/index.ts'),
      formats: ['es'],
      fileName: () => 'canvas.js',
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
