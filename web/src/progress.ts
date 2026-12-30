// A training log that stays on this device: which exercises were done on which day, and with what weight.
// Nothing is ever removed on its own; the history stays until the user clears it.

import { notifyChange } from './changes'

const KEY = 'log'
/** The weights, by day and exercise, in kilograms. Kept apart, so that older logs still read. */
const WEIGHTS = 'weights'

/** The days in local time, as 2026-12-29, and the exercises done on each. */
export type Log = Record<string, string[]>
export type Weights = Record<string, Record<string, number>>

function readJson<T extends object>(key: string, empty: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : empty
  } catch {
    return empty
  }
}

export const readLog = () => readJson<Log>(KEY, {})
export const readWeights = () => readJson<Weights>(WEIGHTS, {})
export const writeLog = (log: Log) => {
  localStorage.setItem(KEY, JSON.stringify(log))
  notifyChange()
}
export const writeWeights = (weights: Weights) => {
  localStorage.setItem(WEIGHTS, JSON.stringify(weights))
  notifyChange()
}

/** The local date, not the UTC one, so that a late workout counts for the right day. */
export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** The date of a day key, at noon, so that a change of summer time never moves it to another day. */
export const dayDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

const daysAgo = (n: number) => {
  const date = new Date()
  date.setDate(date.getDate() - n)
  return date
}

/** The weight used on a day for an exercise, in kilograms, if one was entered. */
export function weightOn(id: string, day = dayKey()): number | undefined {
  return readWeights()[day]?.[id]
}

/** Sets the weight of an exercise on a day, or removes it with null. */
export function setWeight(id: string, kg: number | null, day = dayKey()) {
  const weights = readWeights()
  const list = (weights[day] ??= {})
  if (kg === null) delete list[id]
  else list[id] = kg
  if (!Object.keys(list).length) delete weights[day]
  writeWeights(weights)
}

export function doneToday(id: string) {
  return exercisesOn(dayKey()).includes(id)
}

/** Marks an exercise as done on a day, or takes the mark away again. Returns whether it is done now. */
export function toggleDone(id: string, day = dayKey()) {
  const log = readLog()
  const list = log[day] ?? []
  const done = !list.includes(id)
  log[day] = done ? [...list, id] : list.filter((x) => x !== id)
  if (!log[day].length) delete log[day]
  writeLog(log)
  // An exercise that is not done any more has no weight either.
  if (!done) setWeight(id, null, day)
  return done
}

export function exercisesOn(day: string) {
  return readLog()[day] ?? []
}

/** Days in a row with at least one exercise. A day without training yet does not break the streak until it is over. */
export function streak() {
  const log = readLog()
  const start = log[dayKey()]?.length ? 0 : 1
  let count = 0
  while (log[dayKey(daysAgo(start + count))]?.length) count++
  return count
}

/** The first day that the year view shows: a year ago today. */
export const yearStart = () => dayKey(daysAgo(365))

/** How many days had training in the last year. */
export function daysInYear() {
  const from = yearStart()
  return Object.entries(readLog()).filter(([day, ids]) => day >= from && ids.length).length
}

/** The last twelve months, oldest first, with how many days had training in each. */
export function months() {
  const log = readLog()
  const now = new Date()
  return Array.from({ length: 12 }, (_, i) => {
    const first = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1, 12)
    const prefix = dayKey(first).slice(0, 7)
    const days = Object.entries(log).filter(([day, ids]) => day.startsWith(prefix) && ids.length).length
    return { first, days }
  })
}

/** Body weight in kilograms, one weigh-in per day. */
const BODY = 'bodyweight'
export type BodyWeights = Record<string, number>
export const readBody = () => readJson<BodyWeights>(BODY, {})
export const writeBody = (body: BodyWeights) => {
  localStorage.setItem(BODY, JSON.stringify(body))
  notifyChange()
}

/** Records the body weight of a day, or removes it with null. */
export function setBodyWeight(kg: number | null, day = dayKey()) {
  const body = readBody()
  if (kg === null) delete body[day]
  else body[day] = kg
  writeBody(body)
}

/** All weigh-ins, oldest first. */
export function weighIns() {
  return Object.entries(readBody())
    .filter(([day, kg]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof kg === 'number')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, kg]) => ({ day, kg }))
}

export function clearLog() {
  localStorage.removeItem(KEY)
  localStorage.removeItem(WEIGHTS)
  localStorage.removeItem(BODY)
  notifyChange()
}
