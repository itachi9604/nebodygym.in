// The synced document: one item per piece of data, each with the time it was last changed.
//
//   { items: { 'log:2026-12-29': { t: 1767000000000, v: ['push-up'] }, 'fav:push-up': { t: …, v: null }, … } }
//
// Merging keeps, for every key, the item with the newest time. A deleted item is kept with v: null,
// so a deletion on one device is not undone by an older copy on another.

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isWeight = (v) => typeof v === 'number' && v > 0 && v < 1000
const WEEKDAYS = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
const isMyPlan = (v) =>
  isPlainObject(v) &&
  Object.keys(v).every((k) => k === 'name' || k === 'days') &&
  typeof v.name === 'string' &&
  v.name.trim().length > 0 &&
  v.name.length <= 40 &&
  isPlainObject(v.days) &&
  Object.entries(v.days).every(([day, ids]) => WEEKDAYS.has(day) && Array.isArray(ids) && ids.length <= 40 && ids.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id)))
/** The kinds of keys the app syncs, and what their values may look like. Anything else is dropped. */
const KINDS = [
  // Exercises done on a day.
  [/^log:\d{4}-\d{2}-\d{2}$/, (v) => Array.isArray(v) && v.length <= 200 && v.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id))],
  // Weights per exercise on a day.
  [/^w:\d{4}-\d{2}-\d{2}$/, (v) => isPlainObject(v) && Object.keys(v).length <= 200 && Object.entries(v).every(([id, kg]) => /^[a-z0-9-]{1,80}$/.test(id) && isWeight(kg))],
  // Body weight on a day.
  [/^b:\d{4}-\d{2}-\d{2}$/, isWeight],
  // A favourite exercise.
  [/^fav:[a-z0-9-]{1,80}$/, (v) => v === true],
  // Settings.
  [/^set:place$/, (v) => v === 'gym' || v === 'home' || v === 'office'],
  [/^set:sex$/, (v) => v === 'male' || v === 'female'],
  // The user's own week plan: a name, and for each day of the week the exercises in order.
  [/^plan:my-[a-z0-9]{1,36}$/, isMyPlan],
]


/** The most items one account may hold: years of daily use, far below anything that would strain the phone. */
export const MAX_ITEMS = 20000

/** Keeps only well-formed items. Times in the future (a wrong clock) are brought back to now. */
export function clean(raw, now = Date.now()) {
  const items = {}
  if (!isPlainObject(raw)) return items
  for (const [key, item] of Object.entries(raw)) {
    if (!isPlainObject(item) || typeof item.t !== 'number' || !Number.isFinite(item.t) || item.t <= 0) continue
    const kind = KINDS.find(([pattern]) => pattern.test(key))
    if (!kind || (item.v !== null && !kind[1](item.v))) continue
    items[key] = { t: Math.min(item.t, now), v: item.v }
  }
  return items
}

/** For each key, the newest item wins. On the same time, the larger value wins, so every device ends up the same. */
export function merge(mine, theirs) {
  const out = { ...mine }
  for (const [key, item] of Object.entries(theirs)) {
    const current = out[key]
    if (!current || item.t > current.t || (item.t === current.t && JSON.stringify(item.v) > JSON.stringify(current.v))) out[key] = item
  }
  return out
}
