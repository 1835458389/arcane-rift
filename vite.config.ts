import { defineConfig } from 'vite';

const singleBundle = process.env.SINGLE_BUNDLE === '1';
const base = process.env.VITE_BASE ?? (process.env.GITHUB_ACTIONS === 'true' ? '/arcane-rift/' : './');

export default defineConfig({
  base,
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: singleBundle
      ? undefined
      : {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'vendor-three',
                  test: /node_modules[\\/]three/,
                  priority: 30,
                },
                {
                  name: 'moba-engine',
                  test: /src[\\/]engine/,
                  priority: 20,
                },
                {
                  name: 'moba-render',
                  test: /src[\\/]render/,
                  priority: 10,
                },
              ],
            },
          },
        },
  },
});
