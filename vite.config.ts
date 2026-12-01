import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tsconfigPaths from "vite-tsconfig-paths";
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// https://vite.dev/config/
export default defineConfig({
  base: './',
  resolve: {
    alias: [{ find: /^buffer$/, replacement: require.resolve('buffer/') }],
  },
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: true,
    sourcemap: 'hidden',
  },
  plugins: [
    react(),
    tsconfigPaths()
  ],
})
