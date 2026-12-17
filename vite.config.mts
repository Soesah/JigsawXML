import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';

const demoAssets = [
  'recipe/recipe.xml', 'recipe/recipe.xsd', 'recipe/recipe.xsl',
  'recipe/config.json', 'recipe/recipe.css',
  'article/article.xml', 'article/article.xsd', 'article/article.xsl', 'article/article.css', 'article/config.json',
  'dita/topic.xml', 'dita/topic.xsl', 'dita/config.json', 'dita/oasis-dita-1.3/NOTICE.html',
  'standards.css', 'docbook/guide.xml', 'docbook/guide.xsl', 'docbook/config.json',
  'jats/article.xml', 'jats/article.xsl', 'jats/config.json', 'jats/jats-editor-profile.xsd', 'jats/mathml-disabled.xsd',
  'jats/jats-publishing-1.3/NOTICE.html', 'jats/jats-publishing-1.3/JATS-journalpublishing1-3-elements.xsd',
  ...['xml.xsd', 'xlink.xsd', 'module-ali.xsd'].map(name => `jats/jats-publishing-1.3/standard-modules/${name}`),
  ...readdirSync(fileURLToPath(new URL('./demo/docbook/oasis-docbook-5.0', import.meta.url)))
    .map(name => `docbook/oasis-docbook-5.0/${name}`),
  ...readdirSync(fileURLToPath(new URL('./demo/dita/oasis-dita-1.3/base/xsd', import.meta.url)))
    .map(name => `dita/oasis-dita-1.3/base/xsd/${name}`),
];

export default defineConfig({
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  appType: 'mpa',
  plugins: [{
    name: 'demo-assets',
    generateBundle() {
      for (const asset of demoAssets) {
        const source = readFileSync(fileURLToPath(new URL(`./demo/${asset}`, import.meta.url)));
        this.emitFile({ type: 'asset', fileName: asset, source });
      }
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
      fileURLToPath(new URL('./demo/dita/dita-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/docbook/docbook-demo.html', import.meta.url)),
      fileURLToPath(new URL('./demo/jats/jats-demo.html', import.meta.url)),
    ] },
  },
});
