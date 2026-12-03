import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    svelte(),
    tailwindcss(),
    {
      name: 'watch-reports',
      configureServer(server) {
        server.watcher.add(`${import.meta.dirname}/../evals/reports`)
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 20140,
    strictPort: true,
    allowedHosts: ['evals.jhickey.sh'],
    fs: {
      allow: [
        '.',
        '../node_modules',
        '../evals/reports',
        '../evals/schema.ts',
        '../src/time.ts',
        '../src/ai/efforts.ts',
      ],
    },
  },
})
