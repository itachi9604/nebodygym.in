// The entry screen: what the app shows when it opens. Search, the week plan, progress and body weight.
// main.ts owns the state; this file only draws it and reports taps back through the actions.

import { drawWeightChart } from './chart'
import { dayTitle, type Day, type Plan } from './plan'
import { dayDate, dayKey, readLog, weighIns } from './progress'

export interface Item {
  id: string
  name: string
  muscles: { name: string }[]
}

export interface HomeData {
  username?: string
  /** Signed in and synced without a problem. */
  synced: boolean
  syncLine: string
  place: string
  level: string
  /** Matching exercises for the search box: at the chosen place and level. */
  pool: Item[]
  favourites: Item[]
  recent: Item[]
  plan: Plan
  office: boolean
  /** Today's day of the plan, or undefined on a rest day. */
  today?: Day
  todayTitle: string
  todayCount: number
  todayDone: number
  next: { day: Day; date: Date }
  left: number
  home: boolean
  stats: { today: number; streak: number; year: number }
}

export interface HomeActions {
  open(id: string): void
  explore(options?: { search?: string; favourites?: boolean }): void
  startDay(day: Day | undefined): void
  where(): void
  plans(): void
  track(): void
  addWeight(): void
  weights(): void
  account(): void
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

let actions: HomeActions
let data: HomeData | undefined
/** Which list sits under the search box. Favourites when there are any, until the user picks. */
let tab: 'favourites' | 'recent' | '' = ''

export function initHome(a: HomeActions) {
  actions = a
  const search = $<HTMLInputElement>('home-search')
  search.oninput = results
  search.onkeydown = (event) => {
    if (event.key === 'Enter' && search.value.trim()) actions.explore({ search: search.value.trim() })
  }
  $('home-me').onclick = () => actions.account()
  $('where').onclick = () => actions.where()
  $('change-plan').onclick = () => actions.plans()
  $('explore').onclick = () => actions.explore()
  $('home-track').onclick = () => actions.track()
  $('home-add').onclick = () => actions.addWeight()
  $('home-weights').onclick = () => actions.weights()
  for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    b.onclick = () => {
      tab = b.dataset.tab as typeof tab
      chips()
    }
  }
}

function hello(name?: string) {
  const hour = new Date().getHours()
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  return name ? `Good ${part}, ${name[0].toUpperCase()}${name.slice(1)}` : `Good ${part}`
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const weekday = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'short' })

export function renderHome(next: HomeData) {
  data = next
  $('home-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  $('home-hello').textContent = hello(data.username)
  $('home-me').classList.toggle('on', data.synced)
  $('home-me').setAttribute('aria-label', data.username ? `Account: ${data.username}` : 'Sign in')

  const finished = data.todayCount > 0 && data.todayDone >= data.todayCount
  const left = data.left - (finished ? 1 : 0)
  $('home-sub').textContent = data.office
    ? 'Desk break today · ten minutes at your desk'
    : data.today
      ? `${data.todayTitle} today · ${left ? `${plural(left, 'session')} left this week` : 'last session this week'}`
      : `Rest day today · next: ${weekday(data.next.date)}, ${dayTitle(data.next.day, data.home)}`
  $('where-text').replaceChildren(el('b', { textContent: data.place }), el('span', { textContent: '·' }), el('b', { textContent: data.level }))

  results()
  chips()
  plan(finished)
  progress()
  weight()
  $('home-sync').textContent = data.syncLine
}

/** Up to eight matches under the search box, by name or muscle. */
function results() {
  const box = $('home-results')
  const text = $<HTMLInputElement>('home-search').value.trim().toLowerCase()
  if (!data || !text) return box.replaceChildren()
  const words = text.split(/\s+/)
  const hits = data.pool.filter((e) => words.every((w) => e.name.toLowerCase().includes(w) || e.muscles.some((m) => m.name.toLowerCase().includes(w))))
  const items = hits.slice(0, 8).map((e) => {
    const b = el('button', { type: 'button', onclick: () => actions.open(e.id) }, el('span', { textContent: e.name }), el('small', { textContent: e.muscles[0]?.name ?? '' }))
    return el('li', {}, b)
  })
  if (hits.length > 8) items.push(el('li', {}, el('button', { type: 'button', className: 'all', textContent: `Show all ${hits.length} results`, onclick: () => actions.explore({ search: text }) })))
  if (!hits.length) items.push(el('li', { className: 'none', textContent: 'No exercise matches. Try another word.' }))
  box.replaceChildren(...items)
}

/** Favourites or recently opened exercises, as chips under the search box. */
function chips() {
  if (!data) return
  const shown = tab || (data.favourites.length ? 'favourites' : 'recent')
  for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === shown))
  const list = shown === 'favourites' ? data.favourites : data.recent
  const box = $('home-chips')
  if (!list.length) {
    box.replaceChildren(
      el('p', { className: 'note', textContent: shown === 'favourites' ? 'Tap the heart on an exercise to keep it here.' : 'Exercises you open show up here.' }),
    )
    return
  }
  // Two favourites, then a box for the rest that opens the whole list. Recent shows up to six.
  const room = shown === 'favourites' ? 2 : 6
  const buttons: HTMLElement[] = list.slice(0, room).map((e) => el('button', { type: 'button', textContent: e.name, onclick: () => actions.open(e.id) }))
  if (list.length > room && shown === 'favourites')
    buttons.push(el('button', { type: 'button', className: 'more', textContent: `+${list.length - room} more`, onclick: () => actions.explore({ favourites: true }) }))
  box.replaceChildren(...buttons)
}

function plan(finished: boolean) {
  if (!data) return
  const p = data.plan
  // At the office the week plan does not apply: the desk break takes its place, and there is nothing to change.
  $('plan-name').textContent = data.office ? '10-minute desk break' : p.name
  $('plan-about').textContent = data.office ? 'Any workday · Two for the legs, two for the upper body, two stretches.' : `${plural(p.days.length, 'day')} per week · ${p.about}`
  $('change-plan').hidden = data.office
  const today = $('plan-today')
  const go = $<HTMLButtonElement>('continue')
  go.classList.toggle('done', finished)
  const count = (done: boolean) => el('em', { className: done ? 'ok' : '', textContent: `${data!.todayDone} of ${data!.todayCount} done${done ? ' ✓' : ''}` })
  if (data.office) {
    today.className = 'today-line'
    today.replaceChildren(el('div', {}, el('span', { textContent: 'Today' }), el('b', { textContent: 'Chair, desk or wall' })), count(finished))
    go.textContent = finished ? 'Done for today ✓' : 'Start desk break'
    go.onclick = () => actions.startDay(undefined)
  } else if (data.today) {
    const day = data.today
    today.className = 'today-line'
    today.replaceChildren(
      el('div', {}, el('span', { textContent: 'Today' }), el('b', { textContent: data.todayTitle })),
      count(finished),
    )
    go.textContent = finished ? 'Done for today ✓' : 'Continue this plan'
    go.onclick = () => actions.startDay(day)
  } else {
    const next = data.next
    today.className = 'rest'
    today.replaceChildren(
      el('b', { textContent: 'Rest day 😌' }),
      el('span', {}, 'Next: ', el('strong', { textContent: `${weekday(next.date)} — ${dayTitle(next.day, data.home)}` })),
    )
    go.textContent = 'Train anyway'
    go.onclick = () => actions.startDay(next.day)
  }
  go.classList.toggle('quiet', !data.office && !data.today)
}

function progress() {
  if (!data) return
  const stat = (value: number, label: string) => el('div', {}, el('strong', { textContent: String(value) }), el('span', { textContent: label }))
  $('home-stats').replaceChildren(stat(data.stats.today, 'done today'), stat(data.stats.streak, 'day streak'), stat(data.stats.year, 'days, past year'))
  const log = readLog()
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date()
    date.setDate(date.getDate() - 6 + i)
    const key = dayKey(date)
    const cell = el('div', { className: [log[key]?.length ? 'y' : '', i === 6 ? 't' : ''].join(' ') }, el('i'), date.toLocaleDateString(undefined, { weekday: 'narrow' }))
    cell.title = `${date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}: ${plural(log[key]?.length ?? 0, 'exercise')}`
    return cell
  })
  $('home-week').replaceChildren(...days)
  $('home-week').setAttribute('aria-label', `Last 7 days: trained on ${plural(days.filter((d) => d.classList.contains('y')).length, 'day')}`)
}

/** The latest weigh-in, the change over the last five months, and the graph. */
function weight() {
  const all = weighIns()
  const latest = all.at(-1)
  const box = $('home-weight')
  const chart = $('home-chart')
  $('home-weights').hidden = !all.length
  if (!latest) {
    box.replaceChildren(el('p', { className: 'note', textContent: 'No weigh-ins yet. Add your weight to follow it over time.' }))
    chart.replaceChildren()
    return
  }
  const from = new Date()
  from.setMonth(from.getMonth() - 5, 1)
  const recent = all.filter((w) => w.day >= dayKey(from))
  const first = recent[0]
  const change = first && recent.length >= 2 ? Number((latest.kg - first.kg).toFixed(1)) : undefined
  const since = first ? dayDate(first.day).toLocaleDateString(undefined, { month: 'long' }) : ''
  box.replaceChildren(
    el(
      'div',
      { className: 'weight-top' },
      el('b', { textContent: `${latest.kg} kg` }),
      change === undefined ? '' : el('span', { textContent: `${change > 0 ? '+' : change < 0 ? '−' : '±'}${Math.abs(change)} kg since ${since}` }),
    ),
    el('p', { className: 'note', textContent: `Last weigh-in: ${dayDate(latest.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}` }),
  )
  if (recent.length >= 2) drawWeightChart(chart, recent.map(({ day, kg }) => ({ date: dayDate(day), kg })))
  else chart.replaceChildren()
}
