// A backup file of everything the app keeps on this device: the history, the weights, the favourites and two settings.
// Importing merges: what is on the device already stays, and the file only adds to it.

import { favourites } from './favourites'
import { dayKey, readBody, readLog, readWeights, writeBody, writeLog, writeWeights, type BodyWeights, type Log, type Weights } from './progress'

const APP = 'nebodygym.in'
const VERSION = 1

interface Backup {
  app: typeof APP
  version: number
  exported: string
  log: Log
  weights: Weights
  /** Body weight by day. Older backups have none. */
  body: BodyWeights
  favourites: string[]
  settings: { place?: string; sex?: string }
}

export function exportBackup(): { name: string; text: string } {
  const backup: Backup = {
    app: APP,
    version: VERSION,
    exported: new Date().toISOString(),
    log: readLog(),
    weights: readWeights(),
    body: readBody(),
    favourites: favourites(),
    settings: { place: localStorage.getItem('place') ?? undefined, sex: localStorage.getItem('sex') ?? undefined },
  }
  return { name: `nebodygym-backup-${dayKey()}.json`, text: JSON.stringify(backup, null, 2) }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const ID = /^[a-z0-9-]{1,80}$/

/** Only what looks right is read: a day key, an exercise id, a weight between 0 and 1000 kg. */
function clean(raw: unknown): Backup | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Partial<Backup>
  if (b.app !== APP || typeof b.version !== 'number' || b.version > VERSION) return null
  const log: Log = {}
  for (const [day, ids] of Object.entries(b.log ?? {})) {
    if (!DAY.test(day) || !Array.isArray(ids)) continue
    const valid = [...new Set(ids.filter((id): id is string => typeof id === 'string' && ID.test(id)))]
    if (valid.length) log[day] = valid
  }
  const weights: Weights = {}
  for (const [day, list] of Object.entries(b.weights ?? {})) {
    if (!DAY.test(day) || !list || typeof list !== 'object') continue
    for (const [id, kg] of Object.entries(list)) {
      if (ID.test(id) && typeof kg === 'number' && kg > 0 && kg < 1000) (weights[day] ??= {})[id] = kg
    }
  }
  const body: BodyWeights = {}
  for (const [day, kg] of Object.entries(b.body ?? {})) {
    if (DAY.test(day) && typeof kg === 'number' && kg > 0 && kg < 1000) body[day] = kg
  }
  const favs = Array.isArray(b.favourites) ? b.favourites.filter((id): id is string => typeof id === 'string' && ID.test(id)) : []
  const settings = b.settings && typeof b.settings === 'object' ? b.settings : {}
  return { app: APP, version: b.version, exported: String(b.exported ?? ''), log, weights, body, favourites: favs, settings }
}

export interface Plan {
  backup: Backup
  /** What importing would add, so that the user can see it before anything changes. */
  days: number
  entries: number
  weights: number
  body: number
  favourites: number
}

/** Reads a backup file without changing anything. Null when it is not a backup of this app. */
export function readBackup(text: string): Plan | null {
  let backup: Backup | null
  try {
    backup = clean(JSON.parse(text))
  } catch {
    return null
  }
  if (!backup) return null
  const log = readLog()
  const weights = readWeights()
  const favs = new Set(favourites())
  let days = 0
  let entries = 0
  let added = 0
  for (const [day, ids] of Object.entries(backup.log)) {
    const fresh = ids.filter((id) => !log[day]?.includes(id))
    if (fresh.length && !log[day]?.length) days++
    entries += fresh.length
  }
  for (const [day, list] of Object.entries(backup.weights)) {
    for (const id of Object.keys(list)) if (weights[day]?.[id] === undefined) added++
  }
  const mine = readBody()
  const body = Object.keys(backup.body).filter((day) => mine[day] === undefined).length
  return { backup, days, entries, weights: added, body, favourites: backup.favourites.filter((id) => !favs.has(id)).length }
}

/** Adds the backup to what is on this device. A weight already on the device is kept. */
export function applyBackup({ backup }: Plan) {
  const log = readLog()
  for (const [day, ids] of Object.entries(backup.log)) log[day] = [...new Set([...(log[day] ?? []), ...ids])]
  writeLog(log)
  const weights = readWeights()
  for (const [day, list] of Object.entries(backup.weights)) weights[day] = { ...list, ...weights[day] }
  writeWeights(weights)
  writeBody({ ...backup.body, ...readBody() })
  localStorage.setItem('favourites', JSON.stringify([...new Set([...favourites(), ...backup.favourites])]))
  // Settings only fill in what this device has not chosen yet.
  for (const key of ['place', 'sex'] as const) {
    const value = backup.settings[key]
    if (typeof value === 'string' && !localStorage.getItem(key)) localStorage.setItem(key, value)
  }
}
