import type { Sex } from './player'
import { readClip } from './player/asset'

declare const __BUILD__: string

// The same names as in sw.ts, which serves what is saved here.
const DATA = 'nebodygym-data-v1'
const APP = `nebodygym-app-${__BUILD__}`

/** Pause between two exercises, so that saving never gets in the way of the exercise on screen. */
const PAUSE = 300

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

/** How many of these exercises are saved on this device already. */
export async function countSaved(ids: string[], sex: Sex) {
  if (!supported) return 0
  const cache = await caches.open(DATA)
  let kept = 0
  for (const id of new Set(ids)) if (await isKept(cache, id, sex)) kept++
  return kept
}

export const canSave = supported

/**
 * Saves a list of exercises on this device, one exercise at a time, when the user asks for it.
 * A new call stops the one before. Returns false when it was stopped or when nothing could be saved.
 */
export async function saveAll(ids: string[], sex: Sex, progress: (kept: number, total: number) => void) {
  if (!supported) return false
  const mine = ++run
  const cache = await caches.open(DATA)
  const unique = [...new Set(ids)]
  let kept = await countSaved(unique, sex)
  progress(kept, unique.length)
  for (const id of unique) {
    if (mine !== run) return false
    if (await isKept(cache, id, sex)) continue
    if (!navigator.onLine) {
      // Goes on when the connection comes back.
      await new Promise((resolve) => addEventListener('online', resolve, { once: true }))
      if (mine !== run) return false
    }
    await idle()
    await wait(PAUSE)
    try {
      await keepExercise(cache, id, sex)
      kept++
      progress(kept, unique.length)
    } catch (error) {
      // One exercise that fails does not stop the others. A second tap tries it again.
      console.warn(`Could not save ${id}:`, error)
    }
  }
  return kept === unique.length
}

/** Stops a save that is running, for example when the place changes. */
export function stopSaving() {
  run++
}
