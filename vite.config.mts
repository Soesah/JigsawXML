import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';

const demoAssets: Record<string, string> = {
  '/jigsaw-demo-recipe.xml': '/recipe/recipe.xml',
  '/recipe.xsd': '/recipe/recipe.xsd',
  '/recipe.xsl': '/recipe/recipe.xsl',
  '/config.json': '/recipe/config.json',
  '/article.xml': '/article/article.xml',
  '/article.xsd': '/article/article.xsd',
  '/article.xsl': '/article/article.xsl',
  '/article.css': '/article/article.css',
};

export default defineConfig({
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  plugins: [{
    name: 'demo-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url || '/', 'http://localhost');
        const target = demoAssets[url.pathname];
        if (!target) return next();
        response.writeHead(302, { Location: `${target}${url.search}` }).end();
      });
    },
    generateBundle() {
      for (const [legacy, asset] of Object.entries(demoAssets)) {
        const source = readFileSync(fileURLToPath(new URL(`./demo${asset}`, import.meta.url)));
        this.emitFile({ type: 'asset', fileName: asset.slice(1), source });
        this.emitFile({ type: 'asset', fileName: legacy.slice(1), source });
      }
      this.emitFile({
        type: 'asset',
        fileName: 'recipe/recipe.css',
        source: readFileSync(fileURLToPath(new URL('./demo/recipe/recipe.css', import.meta.url))),
      });
    },
  }],
  server: { port: 8484, strictPort: true },
  build: {
    outDir: '../dist/demo',
    emptyOutDir: true,
    rollupOptions: { input: [
      fileURLToPath(new URL('./demo/index.html', import.meta.url)),
      fileURLToPath(new URL('./demo/recipe/recipe-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/article/article-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/jigsaw-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/article.html', import.meta.url)),
    ] },
  },
});
