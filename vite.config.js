import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// base نسبي حتى يشتغل على GitHub Pages بأي اسم مستودع
export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'عيادة الأسنان',
        short_name: 'العيادة',
        lang: 'ar',
        dir: 'rtl',
        display: 'standalone',
        start_url: './',
        background_color: '#f2f5f4',
        theme_color: '#0f5c54',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { navigateFallback: 'index.html' },
    }),
  ],
});
