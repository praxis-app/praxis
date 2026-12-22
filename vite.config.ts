import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const recovery = mode === 'recovery';
  const env = loadEnv(mode, __dirname, '');
  const clientPort = Number.parseInt(env.CLIENT_PORT || '3000', 10);
  const serverPort = Number.parseInt(env.SERVER_PORT || '3100', 10);
  const host = env.HOST || 'localhost';

  return {
    define: { __PWA_RECOVERY__: recovery },
    envDir: __dirname,
    root: path.resolve(__dirname, 'view'),
    server: {
      port: clientPort,
      proxy: {
        '/api': {
          target: `http://${host}:${serverPort}`,
          changeOrigin: true,
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        injectManifest: {
          ...(recovery && { injectionPoint: undefined }),
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2,ttf}'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        },
        manifest: {
          id: '/',
          name: 'praxis',
          short_name: 'praxis',
          description: 'Chat, collaborate, and make decisions together.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          launch_handler: { client_mode: 'navigate-existing' },
          background_color: '#1a1a1e',
          theme_color: '#ffffff',
          icons: [
            {
              src: '/icons/pwa-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/pwa-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/pwa-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Settings',
              url: '/users/settings',
              icons: [{ src: '/icons/pwa-192.png', sizes: '192x192' }],
            },
            {
              name: 'Notification settings',
              short_name: 'Notifications',
              url: '/users/settings?section=notifications',
              icons: [{ src: '/icons/pwa-192.png', sizes: '192x192' }],
            },
          ],
          // TODO: Add screenshots for a richer install dialog
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'view/src'),
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: [path.resolve(__dirname, 'view/src/test/test-setup.ts')],
    },
  };
});
