import '@fontsource-variable/roboto-mono/wght.css'
import { LEVELS, levelOf, type Level } from './levels'
import { registerWorker } from './offline'
import { favourites, isFavourite, toggleFavourite } from './favourites'
import { DESK_BREAK, PLACES, fits, type Place } from './places'
import { PLAN, dayName, groupsOf, pickPlan } from './plan'
import { clearLog, doneToday, setWeight, streak, toggleToday, today, week, weightToday } from './progress'
import { ExercisePlayer, type Mistake, type Sex } from './player'

interface Exercise {
  id: string
  name: string
  fps: number
  frames: number
  /** In the order of the clip. The hardest working muscle has a share of 1. */
  muscles: { name: string; share: number }[]
  mistakes: (Mistake & { label: string })[]
  set?: string
  level: Level
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const time = $<HTMLInputElement>('time')
const search = $<HTMLInputElement>('search')
const filter = $<HTMLSelectElement>('muscle')
const level = $<HTMLSelectElement>('level')
const day = $<HTMLSelectElement>('day')
const message = $('message')
/** On a phone the list is in a menu that slides in over the player. */
const phone = matchMedia('(max-width: 760px)')

let exercises: Exercise[] = []
let shown: Exercise[] = []
let current: Exercise | undefined
/** The body shown. Remembered on this device, so that it stays after the app is closed. */
let sex: Sex = localStorage.getItem('sex') === 'female' ? 'female' : 'male'
let muscle = 0
let mistake: Mistake | null = null
let wrong = false
/** Where the workout happens. Remembered on this device. */
let place: Place = PLACES.find((p) => p === localStorage.getItem('place')) ?? 'gym'

const player = new ExercisePlayer($<HTMLCanvasElement>('stage'), {
  data: import.meta.env.BASE_URL,
  onFrame(frame) {
    time.value = String(frame)
    time.style.setProperty('--at', `${(100 * frame) / Math.max(1, player.frames - 1)}%`)
    $('frame').textContent = `${frame + 1} / ${player.frames}`
  },
  onMuscle: (hit) => pickMuscle(hit === muscle ? 0 : hit),
})

function say(text: string) {
  message.textContent = text
  message.hidden = !text
}

function chip(text: string, onclick: () => void) {
  const button = document.createElement('button')
  button.textContent = text
  button.onclick = onclick
  return button
}

function pickMuscle(index: number) {
  muscle = index
  player.select(index)
  press()
}

/** Shows a mistake, or the good form at the same place. Without a mistake the whole body is shown. */
function show(next: Mistake | null, bad: boolean) {
  mistake = next
  wrong = Boolean(next) && bad
  player.compare(mistake, wrong)
  press()
}

function press() {
  ;[...$('muscles').children].forEach((b, i) => b.setAttribute('aria-pressed', String(muscle === i + 1)))
  ;[...$('mistakes').children].forEach((b, i) => {
    b.setAttribute('aria-pressed', String(mistake?.id === current!.mistakes[i].id))
    b.classList.toggle('good', !wrong)
  })
  for (const b of document.querySelectorAll<HTMLElement>('[data-form]')) {
    b.setAttribute('aria-pressed', String((b.dataset.form === 'wrong') === wrong))
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-sex]')) {
    b.setAttribute('aria-pressed', String(b.dataset.sex === sex))
  }
  $('play').textContent = player.playing ? 'Pause' : 'Play'
}

async function open() {
  const [id, body] = location.hash.slice(1).split('/')
  const next = exercises.find((e) => e.id === id) ?? exercises[0]
  // An address with a body wins, for shared links; without one, the last choice on this device.
  if (body === 'female' || body === 'male') sex = body
  localStorage.setItem('sex', sex)
  current = next
  muscle = 0
  mistake = null
  wrong = false
  $('forms').hidden = !next.mistakes.length
  document.title = `${next.name} · nebodygym.in`
  $('name').textContent = next.name
  $('muscles').replaceChildren(...next.muscles.map((m, i) => chip(m.name, () => pickMuscle(muscle === i + 1 ? 0 : i + 1))))
  $('mistakes').replaceChildren(...next.mistakes.map((m) => chip(m.label, () => (mistake?.id === m.id && wrong ? show(null, false) : show(m, true)))))
  time.max = String(next.frames - 1)
  mark()
  press()
  marks()
  say('')
  try {
    await player.load(next.id, sex, next.muscles.map((m) => m.share))
  } catch (error) {
    if (current !== next || (error instanceof DOMException && error.name === 'AbortError')) return
    console.error(error)
    say('This exercise could not be loaded. Check your connection and try again.')
  }
}

function go(id: string) {
  location.hash = `${id}/${sex}`
}

function mark() {
  $('list').querySelector('[aria-current]')?.removeAttribute('aria-current')
  const link = $('list').querySelector(`[data-id="${current?.id}"]`)
  link?.setAttribute('aria-current', 'true')
  link?.scrollIntoView({ block: 'nearest' })
}

/** The exercises that can be done where the user works out. */
const here = () => exercises.filter((e) => fits(place, e.id))
/** For a plan: the chosen level and the easier ones, so that an advanced plan still has curls. */
function upToLevel(list: Exercise[]) {
  const upTo = LEVELS.indexOf(level.value as Level)
  return upTo < 0 ? list : list.filter((e) => LEVELS.indexOf(e.level) <= upTo)
}

/** The week plan of the place. At home some days train other muscles, so the names change with the place. */
function days() {
  const keep = day.value
  day.replaceChildren(new Option('All days', ''), ...PLAN.map((d) => new Option(dayName(d, place === 'home'), d.id)))
  // The office has a short break instead of a week plan.
  day.hidden = place === 'office'
  day.value = place === 'office' ? '' : keep
}

/** Lists only the muscle groups that have exercises at the chosen place and level. */
function muscles() {
  const pool = here().filter((e) => !level.value || e.level === level.value)
  const plan = PLAN.find((d) => d.id === day.value)
  // On a day of the plan, the choice is between the two groups of that day.
  const names = plan
    ? groupsOf(plan, place === 'home').map((g) => g.label)
    : [...new Set(pool.flatMap((e) => e.muscles.map((m) => m.name)))].sort()
  const keep = names.includes(filter.value) ? filter.value : ''
  filter.replaceChildren(new Option('All muscles', ''), ...names.map((name) => new Option(name)))
  filter.value = keep
}

function link(e: Exercise) {
  const item = document.createElement('li')
  const a = document.createElement('a')
  a.href = `#${e.id}/${sex}`
  a.dataset.id = e.id
  a.textContent = e.name
  if (doneToday(e.id)) a.classList.add('done')
  a.onclick = (event) => {
    if (event.metaKey || event.ctrlKey) return
    event.preventDefault()
    go(e.id)
    menu(false)
  }
  item.append(a)
  return item
}

function heading(text: string, className = 'group') {
  const item = document.createElement('li')
  item.className = className
  item.textContent = text
  return item
}

function list() {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
  const named = (e: Exercise) => words.every((w) => e.name.toLowerCase().includes(w))
  const pool = here().filter((e) => !level.value || e.level === level.value)
  const items: HTMLLIElement[] = []
  shown = []
  if (onlyFavourites) {
    // All favourites, in the order they were added, whatever the place, level or day.
    shown = favourites()
      .map((id) => exercises.find((e) => e.id === id))
      .filter((e): e is Exercise => Boolean(e) && named(e!))
    items.push(heading('Favourites'), ...shown.map(link))
    if (!favourites().length) items.push(heading('No favourites yet. Tap the heart on an exercise to add it here.', 'note'))
    $('count').textContent = shown.length === 1 ? '1 favourite' : `${shown.length} favourites`
    $('list').replaceChildren(...items)
    mark()
    return
  }
  if (day.value) {
    // The plan is picked before searching, so that searching does not change it.
    const groups = pickPlan(upToLevel(here()), level.value, place === 'home').get(day.value)!
    for (const { group, exercises: picked } of groups) {
      if (filter.value && filter.value !== group.label) continue
      if (!picked.length) {
        if (!words.length) items.push(heading(group.label), heading('Needs equipment, so there is no home exercise for it.', 'note'))
        continue
      }
      const hits = picked.filter(named)
      if (!hits.length) continue
      items.push(heading(group.label), ...hits.map(link))
      shown.push(...hits)
    }
  } else if (place === 'office' && !filter.value && !words.length) {
    // A ready break first, for any level, then everything else that fits an office.
    const routine = DESK_BREAK.map((id) => exercises.find((e) => e.id === id)!).filter(Boolean)
    const rest = pool.filter((e) => !DESK_BREAK.includes(e.id))
    items.push(heading('10-minute desk break'), ...routine.map(link), heading('More office exercises'), ...rest.map(link))
    shown.push(...routine, ...rest)
  } else {
    shown = pool.filter((e) => named(e) && (!filter.value || e.muscles.some((m) => m.name === filter.value)))
    // With a muscle chosen, the exercises that work it hardest come first. Equal shares keep their order.
    if (filter.value) {
      // A few exercises name a muscle twice: the higher share counts.
      const share = (e: Exercise) => Math.max(...e.muscles.filter((m) => m.name === filter.value).map((m) => m.share))
      shown.sort((a, b) => share(b) - share(a))
    }
    items.push(...shown.map(link))
  }
  const count = shown.length === 1 ? '1 exercise' : `${shown.length} exercises`
  $('count').textContent = place === 'home' ? `${count} · no equipment` : place === 'office' ? `${count} · chair, desk or wall` : count
  $('list').replaceChildren(...items)
  mark()
}

const doneButton = $<HTMLButtonElement>('done')
const progress = $<HTMLDialogElement>('progress')

/** The button over the 3D view, and the ticks in the list, for what is done today. */
function marks() {
  const favourite = Boolean(current && isFavourite(current.id))
  favButton.setAttribute('aria-pressed', String(favourite))
  favButton.setAttribute('aria-label', favourite ? 'Remove from favourites' : 'Add to favourites')
  const done = Boolean(current && doneToday(current.id))
  doneButton.setAttribute('aria-pressed', String(done))
  doneButton.textContent = done ? '✓ Done today' : 'Mark done'
  for (const a of $('list').querySelectorAll<HTMLElement>('a[data-id]')) a.classList.toggle('done', doneToday(a.dataset.id!))
  if (progress.open) report()
}

const favButton = $<HTMLButtonElement>('fav')
const favsButton = $<HTMLButtonElement>('favs')
/** The list shows only the favourites while the heart beside "Track your progress" is pressed. */
let onlyFavourites = false

function showFavourites(on: boolean) {
  onlyFavourites = on
  favsButton.setAttribute('aria-pressed', String(on))
  favsButton.setAttribute('aria-label', on ? 'Show all exercises' : 'Show favourite exercises')
}

favButton.onclick = () => {
  if (!current) return
  toggleFavourite(current.id)
  marks()
  if (onlyFavourites) list()
}
favsButton.onclick = () => {
  showFavourites(!onlyFavourites)
  list()
  $('list').scrollTop = 0
}

doneButton.onclick = () => {
  if (!current) return
  toggleToday(current.id)
  marks()
}

/** Fills the progress window: counts, the last seven days, and what was done today. */
function report() {
  const done = today()
  const days = week()
  const most = Math.max(1, ...days.map((d) => d.count))
  const stat = (value: number, label: string) => {
    const box = document.createElement('div')
    box.append(Object.assign(document.createElement('strong'), { textContent: String(value) }), Object.assign(document.createElement('span'), { textContent: label }))
    return box
  }
  $('stats').replaceChildren(
    stat(done.length, 'done today'),
    stat(streak(), 'day streak'),
    stat(days.filter((d) => d.count).length, 'of last 7 days'),
  )
  $('days').replaceChildren(
    ...days.map((d) => {
      const column = document.createElement('div')
      column.className = `${d.count ? 'some' : ''} ${d.today ? 'today' : ''}`
      column.title = `${d.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}: ${d.count}`
      const bar = document.createElement('i')
      bar.style.height = `${(100 * d.count) / most}%`
      column.append(bar, d.date.toLocaleDateString(undefined, { weekday: 'narrow' }))
      return column
    }),
  )
  const items = done.map((id) => {
    const item = document.createElement('li')
    const undo = Object.assign(document.createElement('button'), { textContent: 'Undo' })
    undo.onclick = () => {
      toggleToday(id)
      marks()
    }
    const name = exercises.find((e) => e.id === id)?.name ?? id
    const kg = weightToday(id)
    const weight = Object.assign(document.createElement('button'), {
      className: kg === undefined ? 'weight' : 'weight set',
      textContent: kg === undefined ? 'Weight' : `${kg} kg`,
    })
    weight.setAttribute('aria-label', kg === undefined ? `Add weight for ${name}` : `Weight for ${name}: ${kg} kg. Change`)
    weight.onclick = () => keypad(id, name)
    item.append(weight, Object.assign(document.createElement('span'), { textContent: name }), undo)
    return item
  })
  if (!items.length) items.push(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Nothing yet. Tap “Mark done” on an exercise when you finish it.' }))
  $('today').replaceChildren(...items)
}

const pad = $<HTMLDialogElement>('keypad')
let typed = ''
let weighing = ''

/** The number on the keypad, at most 999.9 kg with one decimal. */
function showTyped() {
  $('kg').textContent = `${typed || '0'} kg`
}

/** Opens the keypad for the weight of an exercise done today. */
function keypad(id: string, name: string) {
  weighing = id
  const kg = weightToday(id)
  typed = kg === undefined ? '' : String(kg)
  $('keypad-name').textContent = name
  $('kg-remove').hidden = kg === undefined
  showTyped()
  pad.showModal()
}

for (const key of $('keys').querySelectorAll<HTMLButtonElement>('button')) {
  key.onclick = () => {
    const k = key.dataset.key === 'back' ? 'back' : key.textContent!
    if (k === 'back') typed = typed.slice(0, -1)
    else if (k === '.') typed = typed.includes('.') ? typed : `${typed || '0'}.`
    else if (!/\.\d$/.test(typed) && typed.replace('.', '').length < 4 && !(typed === '0' && k === '0')) typed = typed === '0' ? k : typed + k
    showTyped()
  }
}
for (const chip of $('suggest').querySelectorAll<HTMLButtonElement>('button')) {
  chip.onclick = () => {
    typed = chip.dataset.kg!
    showTyped()
  }
}
$('kg-save').onclick = () => {
  const kg = Number(typed)
  setWeight(weighing, kg > 0 ? kg : null)
  pad.close()
  report()
}
$('kg-remove').onclick = () => {
  setWeight(weighing, null)
  pad.close()
  report()
}
$('keypad-close').onclick = () => pad.close()
pad.onclick = (event) => {
  if (event.target === pad) pad.close()
}

/** iPhones and iPads, in any browser: they all use Safari underneath, which clears site data after 7 days. */
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

$('track').onclick = () => {
  report()
  // A one-time tip: shown until it is dismissed, and not inside the Home Screen app, which keeps its data.
  $('tip').hidden = !apple || installed || localStorage.getItem('tip') === 'seen'
  progress.showModal()
}
$('tip-ok').onclick = () => {
  localStorage.setItem('tip', 'seen')
  $('tip').hidden = true
}
$('close').onclick = () => progress.close()
// A tap outside the window closes it.
progress.onclick = (event) => {
  if (event.target === progress) progress.close()
}
$('clear').onclick = () => {
  if (!confirm('Delete your whole training history on this device?')) return
  clearLog()
  marks()
}

function choose(next: Place) {
  showFavourites(false)
  place = next
  localStorage.setItem('place', place)
  for (const b of document.querySelectorAll<HTMLElement>('[data-place]')) {
    b.setAttribute('aria-pressed', String(b.dataset.place === place))
  }
  days()
  muscles()
  list()
}

function step(by: number) {
  if (!shown.length) return
  const at = shown.findIndex((e) => e.id === current?.id)
  go(shown[at < 0 ? 0 : (at + by + shown.length) % shown.length].id)
}

function toggle() {
  if (player.playing) player.pause()
  else player.play()
  press()
}

$('previous').onclick = () => step(-1)
$('next').onclick = () => step(1)
$('play').onclick = toggle
time.oninput = () => {
  player.pause()
  player.seek(Number(time.value))
  press()
}
$<HTMLSelectElement>('speed').onchange = (e) => (player.speed = Number((e.target as HTMLSelectElement).value))
search.oninput = list
filter.onchange = () => {
  showFavourites(false)
  list()
  // Show the top of the new order, not the place of the open exercise.
  $('list').scrollTop = 0
}
level.onchange = day.onchange = () => {
  showFavourites(false)
  muscles()
  list()
}
for (const b of document.querySelectorAll<HTMLElement>('[data-place]')) {
  b.onclick = () => choose(b.dataset.place as Place)
}
for (const b of document.querySelectorAll<HTMLElement>('[data-sex]')) {
  b.onclick = () => (location.hash = `${current?.id}/${b.dataset.sex}`)
}
for (const b of document.querySelectorAll<HTMLElement>('[data-form]')) {
  // A second click on the good form goes back to the whole body.
  b.onclick = () => (b.dataset.form === 'wrong' ? show(mistake ?? current!.mistakes[0], true) : show(wrong ? mistake : null, false))
}
function menu(show: boolean) {
  if (show && !phone.matches) return
  document.body.classList.toggle('menu', show)
  $('scrim').hidden = !show
  $('menu').setAttribute('aria-expanded', String(show))
  if (show) mark()
}

$('menu').onclick = () => menu(!document.body.classList.contains('menu'))
$('scrim').onclick = () => menu(false)
phone.addEventListener('change', () => menu(false))
addEventListener('hashchange', open)
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('menu')) return menu(false)
  if (e.target !== document.body) return
  if (e.key === ' ') {
    e.preventDefault()
    toggle()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    player.pause()
    player.seek(player.frame + (e.key === 'ArrowLeft' ? -1 : 1))
    press()
  }
})

registerWorker()

// Opened from the home screen: start at the beginning, even if the phone saved the address of an exercise.
const installed =
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
if (installed && location.hash && !sessionStorage.getItem('started')) history.replaceState(null, '', location.pathname)
sessionStorage.setItem('started', '1')

fetch(`${import.meta.env.BASE_URL}catalog.json`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((all: Omit<Exercise, 'level'>[]) => {
    exercises = all.map((e) => ({ ...e, level: levelOf(e) }))
    choose(place)
    return open()
  })
  .catch((error) => {
    console.error(error)
    say('The exercise list could not be loaded.')
  })
