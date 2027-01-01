import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/three/') &&
            !normalized.includes('/examples/jsm/loaders/GLTFLoader') &&
            !normalized.includes('/examples/jsm/libs/meshopt_decoder')
          ) {
            return 'three';
          }
          if (
            normalized.includes('/node_modules/preact/') ||
            normalized.includes('/node_modules/@preact/signals')
          ) {
            return 'preact';
          }
          if (
            normalized.includes('/node_modules/motion') ||
            normalized.includes('/node_modules/framer-motion')
          ) {
            return 'motion';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
});
