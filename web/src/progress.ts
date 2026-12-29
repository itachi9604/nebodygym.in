// A training log that stays on this device: which exercises were done on which day.

const KEY = 'log'
/** The weights, by day and exercise, in kilograms. Kept apart, so that older logs still read. */
const WEIGHTS = 'weights'

/** The days in local time, as 2026-12-29, and the exercises done on each. */
type Log = Record<string, string[]>

function read(): Log {
  try {
    const log = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return log && typeof log === 'object' ? (log as Log) : {}
  } catch {
    return {}
  }
}

function write(log: Log) {
  localStorage.setItem(KEY, JSON.stringify(log))
}

/** The local date, not the UTC one, so that a late workout counts for the right day. */
export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const daysAgo = (n: number) => {
  const date = new Date()
  date.setDate(date.getDate() - n)
  return date
}

type Weights = Record<string, Record<string, number>>

function readWeights(): Weights {
  try {
    const weights = JSON.parse(localStorage.getItem(WEIGHTS) ?? '{}') as unknown
    return weights && typeof weights === 'object' ? (weights as Weights) : {}
  } catch {
    return {}
  }
}

/** The weight used today for an exercise, in kilograms, if one was entered. */
export function weightToday(id: string): number | undefined {
  return readWeights()[dayKey()]?.[id]
}

/** Sets today's weight for an exercise, or removes it with null. */
export function setWeight(id: string, kg: number | null) {
  const weights = readWeights()
  const day = (weights[dayKey()] ??= {})
  if (kg === null) delete day[id]
  else day[id] = kg
  if (!Object.keys(day).length) delete weights[dayKey()]
  localStorage.setItem(WEIGHTS, JSON.stringify(weights))
}

export function doneToday(id: string) {
  return (read()[dayKey()] ?? []).includes(id)
}

/** Marks an exercise as done today, or takes the mark away again. Returns whether it is done now. */
export function toggleToday(id: string) {
  const log = read()
  const today = dayKey()
  const list = log[today] ?? []
  const done = !list.includes(id)
  log[today] = done ? [...list, id] : list.filter((x) => x !== id)
  if (!log[today].length) delete log[today]
  write(log)
  // An exercise that is not done any more has no weight either.
  if (!done) setWeight(id, null)
  return done
}

export function today() {
  return read()[dayKey()] ?? []
}

/** Days in a row with at least one exercise. A day without training yet does not break the streak until it is over. */
export function streak() {
  const log = read()
  const start = log[dayKey()]?.length ? 0 : 1
  let count = 0
  while (log[dayKey(daysAgo(start + count))]?.length) count++
  return count
}

/** The last seven days, oldest first, with how many exercises were done on each. */
export function week() {
  const log = read()
  return Array.from({ length: 7 }, (_, i) => {
    const date = daysAgo(6 - i)
    return { date, count: log[dayKey(date)]?.length ?? 0, today: i === 6 }
  })
}

export function totalDays() {
  return Object.keys(read()).length
}

export function clearLog() {
  localStorage.removeItem(KEY)
  localStorage.removeItem(WEIGHTS)
}
