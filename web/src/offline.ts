import type { Sex } from './player'
import { readClip } from './player/asset'

declare const __BUILD__: string

// The same names as in sw.ts, which serves what is saved here.
const DATA = 'nebodygym-data-v1'
const APP = `nebodygym-app-${__BUILD__}`

/** Pause between two exercises, so that the background download never gets in the way. */
const PAUSE = 800

const base = new URL(import.meta.env.BASE_URL, location.href)
const at = (path: string) => new URL(path, base).href
/** The Cache API only exists on https and on localhost. */
const supported = 'caches' in globalThis

interface Connection {
  saveData?: boolean
  effectiveType?: string
}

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

/** Phones that save data, or have a slow connection, only keep what is watched. */
function frugal() {
  const connection = (navigator as Navigator & { connection?: Connection }).connection
  return Boolean(connection?.saveData || connection?.effectiveType?.includes('2g'))
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const idle = () => new Promise((resolve) => ('requestIdleCallback' in globalThis ? requestIdleCallback(resolve, { timeout: 3000 }) : setTimeout(resolve, 200)))

/** Downloads one file into the cache, unless it is there already. Returns its bytes when they are needed. */
async function keep(cache: Cache, url: string, read = false) {
  let response = await cache.match(url, { ignoreVary: true })
  if (!response) {
    await cache.add(url)
    response = await cache.match(url, { ignoreVary: true })
  }
  return read ? response!.arrayBuffer() : null
}

/** All the files of one exercise: its clip, and the rig, skin and equipment that the clip names. */
async function keepExercise(cache: Cache, id: string, sex: Sex) {
  const clip = readClip((await keep(cache, at(`clips/${id}-${sex}.bin`), true))!)
  const { rig, prop, stationary, pieces = [], rigid = [] } = clip.header
  const pairs = [`rigs/${rig}`, ...[prop, stationary, ...pieces.map(([name]) => name), ...rigid].filter(Boolean).map((n) => `equipment/${n}`)]
  // One file after the other, so that the download stays light.
  for (const pair of pairs) {
    await keep(cache, at(`${pair}.json`))
    await keep(cache, at(`${pair}.bin`))
  }
  await keep(cache, at(`skins/${sex}.jpg`))
}

async function isKept(cache: Cache, id: string, sex: Sex) {
  return Boolean(await cache.match(at(`clips/${id}-${sex}.bin`), { ignoreVary: true }))
}

let run = 0

/**
 * Saves a list of exercises on the phone in the background, one exercise at a time.
 * A new call stops the one before, so the list can follow the chosen level and body.
 */
export async function saveInBackground(ids: string[], sex: Sex, progress: (kept: number, total: number) => void) {
  if (!supported) return
  const mine = ++run
  const cache = await caches.open(DATA)
  const unique = [...new Set(ids)]
  let kept = 0
  for (const id of unique) if (await isKept(cache, id, sex)) kept++
  progress(kept, unique.length)
  if (frugal()) return

  for (const id of unique) {
    if (mine !== run) return
    if (await isKept(cache, id, sex)) continue
    await idle()
    await wait(PAUSE)
    if (mine !== run) return
    if (!navigator.onLine) {
      // Goes on when the connection comes back.
      await new Promise((resolve) => addEventListener('online', resolve, { once: true }))
      if (mine !== run) return
    }
    try {
      await keepExercise(cache, id, sex)
      kept++
      progress(kept, unique.length)
    } catch (error) {
      // One exercise that fails does not stop the others. It is tried again on the next visit.
      console.warn(`Could not save ${id}:`, error)
    }
  }
}
