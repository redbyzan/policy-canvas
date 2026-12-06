import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(import.meta.dirname),
  publicDir: resolve(import.meta.dirname, '../../public'),
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    copyPublicDir: false,
    assetsDir: 'review-pilot-assets',
    rollupOptions: {
      output: {
        entryFileNames: 'review-pilot-assets/main.js',
        chunkFileNames: 'review-pilot-assets/[name].js',
        assetFileNames: (assetInfo) => assetInfo.name?.endsWith('.css')
          ? 'review-pilot-assets/main.css'
          : 'review-pilot-assets/[name][extname]',
        manualChunks: undefined,
      },
    },
  },
});
