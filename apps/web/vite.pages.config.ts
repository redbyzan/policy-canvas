import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  plugins: [react()],
  build: {
    target: 'es2022',
    outDir: 'dist/pages',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        projects: resolve(import.meta.dirname, 'src/pages/projects.tsx'),
        tools: resolve(import.meta.dirname, 'src/pages/tools.tsx'),
        work: resolve(import.meta.dirname, 'src/pages/work.tsx'),
      },
      output: { entryFileNames: '[name].js', chunkFileNames: 'page-assets/[hash].js' },
    },
  },
});
