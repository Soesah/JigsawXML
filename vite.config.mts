import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  server: { port: 8484, strictPort: true },
  build: {
    outDir: '../dist/demo',
    emptyOutDir: true,
    rollupOptions: { input: [
      fileURLToPath(new URL('./demo/jigsaw-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/article.html', import.meta.url)),
    ] },
  },
});
