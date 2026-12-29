import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': { target: process.env.API_TARGET || 'http://127.0.0.1:3001',
    // Abort the upstream request when the browser cancels the search.
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, _req, res) => {
        (res as import('node:http').ServerResponse).once('close', () => {
          if (!(res as import('node:http').ServerResponse).writableEnded) proxyReq.destroy();
        });
      });
    },
  } } },
});
