// Accounts and sync. The app works without an account; signing in keeps the same data on every device.
//
// Every piece of data is an item with the time it last changed (see server/sync.js):
//   log:<day>  exercises done     w:<day>  their weights     b:<day>  body weight     fav:<id>  a favourite
// The server keeps, for each item, the newest version, and a deleted item stays deleted (v: null).
// Settings like the place and the body are not synced: a phone at the gym and a laptop at work may differ.

import { cleanPlan, myPlans, writeMyPlans } from './my-plans'
import type { MyPlan } from './plan'
import { CHANGED, SYNCED } from './changes'
import { favourites, writeFavourites } from './favourites'
import { readBody, readLog, readWeights, writeBody, writeLog, writeWeights, type BodyWeights, type Log, type Weights } from './progress'

const API = (import.meta.env.VITE_API_URL as string | undefined) || 'https://api.nebodygym.in'
const SESSION = 'account'
const ITEMS = 'syncItems'
const LAST = 'syncedAt'

type Value = string[] | Record<string, number> | number | true | string | MyPlan
interface Item {
  t: number
  v: Value | null
}
type Items = Record<string, Item>

export interface Session {
  token: string
  username: string
}

/** Why a request failed: on this device's side (`offline`), the server's side (`unavailable`), or an answer from the server. */
export type Problem = 'offline' | 'unavailable' | 'answer'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly problem: Problem = 'answer',
  ) {
    super(message)
  }
}

const OFFLINE = new ApiError(0, 'You are offline. Check your internet connection and try again.', 'offline')
const UNAVAILABLE = new ApiError(0, 'The sync server is not available right now. Your progress is safe on this device; try again in a little while.', 'unavailable')

/**
 * The server did not answer. Whose side is it on? If this site itself still loads, the device is online and the
 * server (the phone, its connection, or Dukoi) is down. A quick request to our own site tells which.
 */
async function whyUnreachable() {
  if (!navigator.onLine) return OFFLINE
  try {
    const ping = await fetch(new URL(`manifest.webmanifest?ping=${Date.now()}`, location.href), { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    return ping.ok ? UNAVAILABLE : OFFLINE
  } catch {
    return OFFLINE
  }
}

// ---- The session on this device ----

export function session(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION) ?? 'null') as Session | null
    return value?.token && value.username ? value : null
  } catch {
    return null
  }
}
const keepSession = (value: Session | null) => (value ? localStorage.setItem(SESSION, JSON.stringify(value)) : localStorage.removeItem(SESSION))

export const lastSynced = () => Number(localStorage.getItem(LAST)) || 0

// ---- Talking to the server ----

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = session()?.token
  let response: Response
  try {
    response = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    // Also what a browser reports when Cloudflare answers for a server that is down: its error page has no
    // permission headers for this site, so the browser hides it as a failed request.
    throw await whyUnreachable()
  }
  // Cloudflare's own errors when it cannot reach the phone (bad gateway, not running, tunnel down).
  if ([502, 503, 504, 520, 521, 522, 523, 524, 530].includes(response.status) && !response.headers.get('content-type')?.includes('application/json')) {
    throw UNAVAILABLE
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string } & T
  if (!response.ok) {
    // The server ended the session (signed out elsewhere, password changed): this device signs out too.
    if (response.status === 401 && token && path !== '/account/password' && path !== '/account/delete') signOutHere()
    throw new ApiError(response.status, data.error ?? 'Something went wrong. Try again.')
  }
  return data
}

// ---- What is on this device, as items ----

/** The data on this device, as plain values by item key. */
function localValues(): Record<string, Value> {
  const values: Record<string, Value> = {}
  for (const [day, ids] of Object.entries(readLog())) if (ids.length) values[`log:${day}`] = ids
  for (const [day, list] of Object.entries(readWeights())) if (Object.keys(list).length) values[`w:${day}`] = list
  for (const [day, kg] of Object.entries(readBody())) values[`b:${day}`] = kg
  for (const id of favourites()) values[`fav:${id}`] = true
  // The body, once chosen by hand. Not before, so a new device does not overwrite the account's choice.
  const sex = localStorage.getItem('sexChoice')
  if (sex === 'male' || sex === 'female') values['set:sex'] = sex
  for (const [id, plan] of Object.entries(myPlans())) values[`plan:${id}`] = plan
  return values
}

const readItems = (): Items => {
  try {
    return (JSON.parse(localStorage.getItem(ITEMS) ?? '{}') as Items) ?? {}
  } catch {
    return {}
  }
}
const writeItems = (items: Items) => localStorage.setItem(ITEMS, JSON.stringify(items))
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Gives every changed item the time now: new or changed values, and values that are gone (v: null).
 * Runs after every change, whether signed in or not, so the times are right when the user signs in later.
 * Returns whether anything changed.
 */
function stamp(now = Date.now()) {
  const values = localValues()
  const items = readItems()
  let changed = false
  for (const [key, value] of Object.entries(values)) {
    if (!items[key] || items[key].v === null || !same(items[key].v, value)) {
      items[key] = { t: now, v: value }
      changed = true
    }
  }
  for (const [key, item] of Object.entries(items)) {
    if (item.v !== null && !(key in values)) {
      items[key] = { t: now, v: null }
      changed = true
    }
  }
  if (changed) writeItems(items)
  return changed
}

/** The same rule as the server: the newest item wins, and on the same time the larger value. */
function merge(mine: Items, theirs: Items) {
  const out = { ...mine }
  for (const [key, item] of Object.entries(theirs)) {
    const current = out[key]
    if (!current || item.t > current.t || (item.t === current.t && JSON.stringify(item.v) > JSON.stringify(current.v))) out[key] = item
  }
  return out
}

/** Writes merged items back into the app's own storage. */
function apply(items: Items) {
  const log: Log = {}
  const weights: Weights = {}
  const body: BodyWeights = {}
  const favs: string[] = []
  const plans: Record<string, MyPlan> = {}
  for (const [key, { v }] of Object.entries(items)) {
    if (v === null) continue
    const [kind, rest] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (kind === 'log' && Array.isArray(v)) log[rest] = v
    else if (kind === 'w' && typeof v === 'object' && !Array.isArray(v)) weights[rest] = v as Record<string, number>
    else if (kind === 'b' && typeof v === 'number') body[rest] = v
    else if (kind === 'fav' && v === true) favs.push(rest)
    else if (kind === 'plan' && cleanPlan(v)) plans[rest] = cleanPlan(v)!
    else if (key === 'set:sex' && (v === 'male' || v === 'female') && localStorage.getItem('sexChoice') !== v) {
      localStorage.setItem('sexChoice', v)
      localStorage.setItem('sex', v)
    }
  }
  // Favourites keep the order this device had, with new ones after.
  const order = favourites().filter((id) => favs.includes(id))
  if (!same(readLog(), log)) writeLog(log)
  if (!same(readWeights(), weights)) writeWeights(weights)
  if (!same(readBody(), body)) writeBody(body)
  const nextFavs = [...order, ...favs.filter((id) => !order.includes(id))]
  if (!same(favourites(), nextFavs)) writeFavourites(nextFavs)
  if (!same(myPlans(), plans)) writeMyPlans(plans)
}

// ---- Syncing ----

export type SyncState = 'idle' | 'syncing' | 'offline' | 'unavailable' | 'error'
let state: SyncState = 'idle'
let running: Promise<void> | null = null
let again = false
export const syncState = () => state

/** Sends this device's items, takes the merged ones back, and applies them. One at a time; a change meanwhile syncs again. */
export function syncNow(): Promise<void> {
  if (!session()) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    state = 'syncing'
    dispatchEvent(new Event(SYNCED))
    try {
      stamp()
      const { items } = await call<{ items: Items }>('POST', '/sync', { items: readItems() })
      // Changes made while the request was out are newer, so they stay.
      stamp()
      const merged = merge(items, readItems())
      writeItems(merged)
      apply(merged)
      localStorage.setItem(LAST, String(Date.now()))
      state = 'idle'
    } catch (error) {
      state = error instanceof ApiError && error.problem !== 'answer' ? error.problem : 'error'
      if (!(error instanceof ApiError)) console.error(error)
    } finally {
      running = null
      dispatchEvent(new Event(SYNCED))
    }
    if (again) {
      again = false
      await syncNow()
    }
  })()
  return running
}

let timer = 0
addEventListener(CHANGED, () => {
  // Times are kept even when signed out; a sync follows a short pause, so a burst of changes is one request.
  if (!stamp() || !session()) return
  clearTimeout(timer)
  timer = window.setTimeout(() => void syncNow(), 1500)
})
addEventListener('online', () => void syncNow())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastSynced() > 60_000) void syncNow()
})

// ---- Accounts ----

interface SignedIn {
  token: string
  username: string
  recovery?: string
}

function start(result: SignedIn) {
  keepSession({ token: result.token, username: result.username })
  // Signing in only adds. Deletions made on this device while signed out (Clear history, or an account that
  // was here before) stay on this device: without this they would be newer than the account's data and wipe it.
  const items = readItems()
  for (const [key, item] of Object.entries(items)) if (item.v === null) delete items[key]
  writeItems(items)
  // What is on this device joins the account: nothing is lost on either side. The first sync runs in the
  // background, so the window can close at once; the account box shows "Syncing…" meanwhile.
  void syncNow()
  return result
}

export const signUp = async (username: string, password: string) => start(await call<SignedIn>('POST', '/auth/signup', { username, password }))
export const logIn = async (username: string, password: string) => start(await call<SignedIn>('POST', '/auth/login', { username, password }))
export const recover = async (username: string, recovery: string, password: string) =>
  start(await call<SignedIn>('POST', '/auth/recover', { username, recovery, password }))

export const changePassword = (current: string, password: string) => call<{ ok: true }>('POST', '/account/password', { current, password })

/** Signs this device out. The data stays on the device; it just stops syncing. */
function signOutHere() {
  keepSession(null)
  localStorage.removeItem(LAST)
  state = 'idle'
  dispatchEvent(new Event(SYNCED))
}

export async function signOut() {
  await call('POST', '/auth/logout').catch(() => {})
  signOutHere()
}

/** Deletes the account and everything synced to it. This device keeps its own copy. */
export async function deleteAccount(password: string) {
  await call('POST', '/account/delete', { password })
  signOutHere()
}
