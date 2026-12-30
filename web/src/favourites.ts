// Favourite exercises, kept on this device.

import { notifyChange } from './changes'

const KEY = 'favourites'

function read(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function favourites() {
  return read()
}

export function isFavourite(id: string) {
  return read().includes(id)
}

/** Adds the exercise to the favourites, or takes it out. Returns whether it is a favourite now. */
export function toggleFavourite(id: string) {
  const list = read()
  const on = !list.includes(id)
  writeFavourites(on ? [...list, id] : list.filter((x) => x !== id))
  return on
}

export function writeFavourites(list: string[]) {
  localStorage.setItem(KEY, JSON.stringify([...new Set(list)]))
  notifyChange()
}
