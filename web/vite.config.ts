import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  // Relative addresses, so that the build also works in a folder of a site.
  base: './',
  // The data folder is served as it is, and copied into the build.
  publicDir: '../data',
  // A new name for the cache of the page with every build, so that phones get the new code.
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: { main: here('index.html'), sw: here('src/sw.ts') },
      // The service worker has to sit next to index.html to work for the whole site.
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: { testTimeout: 30_000 },
})
