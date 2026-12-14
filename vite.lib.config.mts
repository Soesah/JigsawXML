import { defineConfig, Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const polyfillAsset = (): Plugin => {
  let reference: string;
  return {
    name: 'jigsaw-polyfill-asset',
    enforce: 'pre',
    buildStart() {
      reference = this.emitFile({ type: 'asset', name: 'xslt-polyfill.min.js',
        source: readFileSync(file('./node_modules/xslt-polyfill/xslt-polyfill.min.js')) });
      this.emitFile({ type: 'asset', fileName: 'editor-xsl-transform.xsl',
        source: readFileSync(file('./public/editor-xsl-transform.xsl')) });
      this.emitFile({ type: 'asset', fileName: 'LICENSES/xslt-polyfill-LICENSE',
        source: readFileSync(file('./third-party/xslt-polyfill-LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'LICENSES/JigsawMD-LICENSE',
        source: readFileSync(file('./src/jigsaw/assets/JigsawMD-LICENSE')) });
    },
    resolveId(id) {
      if (id === 'xslt-polyfill/xslt-polyfill.min.js?url') return '\0jigsaw-xslt-polyfill';
    },
    load(id) {
      if (id === '\0jigsaw-xslt-polyfill') return `export default import.meta.ROLLUP_FILE_URL_${reference}`;
    },
  };
};

export default defineConfig({
  plugins: [vue(), polyfillAsset()],
  base: './',
  publicDir: false,
  resolve: { alias: { '@': file('./src') } },
  build: {
    outDir: 'dist/lib',
    lib: { entry: file('./src/jigsaw/index.ts'), formats: ['es'], fileName: 'jigsaw' },
    rollupOptions: { external: ['vue', 'vuex'] },
  },
});
