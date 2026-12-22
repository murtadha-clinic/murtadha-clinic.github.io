import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

const m = (f) => fileURLToPath(new URL('./src/demo/' + f, import.meta.url));

// نسخة تجريبية: نفس التطبيق لكن بقاعدة بيانات وهمية داخل المتصفح، وكل شيء بملف HTML واحد
export default defineConfig({
  base: './',
  mode: 'demo',
  plugins: [viteSingleFile()],
  resolve: {
    alias: [
      { find: /^firebase\/app$/, replacement: m('mock-app.js') },
      { find: /^firebase\/auth$/, replacement: m('mock-auth.js') },
      { find: /^firebase\/firestore$/, replacement: m('mock-firestore.js') },
    ],
  },
  build: { outDir: 'dist-demo', emptyOutDir: true },
});
