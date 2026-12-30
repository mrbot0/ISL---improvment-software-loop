import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { wordsInPieces } from './wordsInPieces.js';

const API = process.env.AGENTS_API || 'http://localhost:7878';

/**
 * ISL refuses writes that come from another site. A request from THIS dev server's own pages is
 * presented as the API's; any other Origin travels unchanged, and is refused there as it should be.
 */
const ownOrigin = (proxy) => {
  const rewrite = (out, req) => {
    if (req.headers.origin === `http://${req.headers.host}`) out.setHeader('origin', new URL(API).origin);
  };
  proxy.on('proxyReq', rewrite);
  proxy.on('proxyReqWs', rewrite);
};

const src = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [wordsInPieces({ src, languages: { it: `${src}/italian.js` } }), react()],
  server: {
    port: 5273,
    proxy: {
      '/api': { target: API, changeOrigin: true, configure: ownOrigin },
      '/ws': { target: API.replace('http', 'ws'), ws: true, changeOrigin: true, configure: ownOrigin },
    },
  },
  // `--mode catalog` builds the catalogue of the components instead (catalog/): it is not part of what is served.
  build: { outDir: 'dist', emptyOutDir: true, ...(mode === 'catalog' ? { rollupOptions: { input: 'catalog.html' } } : {}) },
  // Frontend tests (ISL_Frontend §12): jsdom + Testing Library, so a change that breaks a
  // component fails CI instead of the operator's screen.
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    // A whole page checked for accessibility takes seconds when the computer is busy: that is not a failure.
    testTimeout: 20_000,
  },
}));
