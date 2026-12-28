import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/**
 * The files in web/static (app icons and the manifest) go next to index.html as they are.
 * The public folder is already the data folder, which the iPhone and Android apps share.
 */
function statics(): Plugin {
  const folder = here('static')
  const files = () => readdirSync(folder)
  return {
    name: 'statics',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = request.url?.split('?')[0].replace(/^\//, '')
        if (!name || !files().includes(name)) return next()
        if (name.endsWith('.webmanifest')) response.setHeader('Content-Type', 'application/manifest+json')
        response.end(readFileSync(`${folder}/${name}`))
      })
    },
    generateBundle() {
      for (const name of files()) this.emitFile({ type: 'asset', fileName: name, source: readFileSync(`${folder}/${name}`) })
    },
  }
}

export default defineConfig({
  // Relative addresses, so that the build also works in a folder of a site.
  base: './',
  // The data folder is served as it is, and copied into the build.
  publicDir: '../data',
  plugins: [statics()],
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
