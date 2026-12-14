import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  server: { port: 8484, strictPort: true },
  build: {
    outDir: 'dist/demo',
    rollupOptions: { input: fileURLToPath(new URL('./jigsaw-demo.html', import.meta.url)) },
  },
});
