// Offline use. The service worker (sw.ts) keeps every exercise that is opened, so it plays again without a connection.
// Nothing is downloaded ahead: only what the user has watched is kept.

declare const __BUILD__: string

// The same name as in sw.ts.
const APP = `nebodygym-app-${__BUILD__}`

const base = new URL(import.meta.env.BASE_URL, location.href)
const at = (path: string) => new URL(path, base).href
/** The Cache API only exists on https and on localhost. */
const supported = 'caches' in globalThis

export function registerWorker() {
  if (!supported || !('serviceWorker' in navigator) || !import.meta.env.PROD) return
  navigator.serviceWorker.register(at('sw.js')).catch((error) => console.warn('No offline support:', error))
  // Asks the browser not to clear the saved files when space runs low. Browsers may say no.
  void navigator.storage?.persist?.()
  // The page and its code were downloaded before the worker started, so they are saved here.
  void keepApp()
}

async function keepApp() {
  const code = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .filter((url) => url.startsWith(at('assets/')))
  const cache = await caches.open(APP)
  for (const url of [at('./'), at('catalog.json'), ...code]) {
    if (!(await cache.match(url, { ignoreVary: true }))) await cache.add(url).catch(() => {})
  }
}
