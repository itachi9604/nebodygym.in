// The service worker. It keeps the 3D files on the phone after the first download, and the page itself for offline use.
// Built to sw.js next to index.html (see vite.config.ts), because a worker only controls the folder it is in.

declare const __BUILD__: string

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void
}
interface FetchEvent extends ExtendableEvent {
  request: Request
  respondWith(response: Promise<Response>): void
}
interface WorkerScope {
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void
  skipWaiting(): Promise<void>
  clients: { claim(): Promise<void> }
  registration: { scope: string }
}

const worker = self as unknown as WorkerScope

/** Clips, rigs, skins and equipment. Raise the number when these files change, so that phones fetch them again. */
const DATA = 'nebodygym-data-v2'
/** The page, its code and the catalog. A new build gets a new cache. */
const APP = `nebodygym-app-${__BUILD__}`

const scope = new URL(worker.registration.scope)
const DATA_PATH = /^(clips|rigs|skins|equipment)\//

worker.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP)
      .then((cache) => cache.addAll(['./', './catalog.json']))
      .then(() => worker.skipWaiting()),
  )
})

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Old caches go: the page of an earlier build, and 3D files from before the data version was raised.
      .then((names) => Promise.all(names.filter((n) => n.startsWith('nebodygym-') && n !== APP && n !== DATA).map((n) => caches.delete(n))))
      .then(() => worker.clients.claim()),
  )
})

worker.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  const path = url.pathname.slice(scope.pathname.length)

  if (DATA_PATH.test(path)) event.respondWith(cacheFirst(DATA, request))
  else if (path.startsWith('assets/')) event.respondWith(cacheFirst(APP, request))
  else if (request.mode === 'navigate' || path === '' || path === 'index.html' || path === 'catalog.json')
    event.respondWith(networkFirst(request))
})

/** From the phone if it is there, otherwise downloaded once and kept. */
async function cacheFirst(name: string, request: Request) {
  const cache = await caches.open(name)
  const kept = await cache.match(request, { ignoreVary: true })
  if (kept) return kept
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

/** The newest page when online, the kept one when offline. */
async function networkFirst(request: Request) {
  const cache = await caches.open(APP)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request.mode === 'navigate' ? './' : request, response.clone())
    return response
  } catch (error) {
    // Hosts send headers like `Vary: Origin`, which would hide the kept copy from a request with other headers.
    const kept =
      (await cache.match(request, { ignoreVary: true })) ??
      (request.mode === 'navigate' ? await cache.match('./', { ignoreVary: true }) : undefined)
    if (kept) return kept
    throw error
  }
}
