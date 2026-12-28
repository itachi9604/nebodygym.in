import '@fontsource-variable/roboto-mono/wght.css'
import { LEVELS, levelOf, type Level } from './levels'
import { canSave, countSaved, registerWorker, saveAll, stopSaving } from './offline'
import { DESK_BREAK, PLACES, PLACE_NAMES, fits, type Place } from './places'
import { PLAN, dayName, groupsOf, pickPlan } from './plan'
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
let sex: Sex = 'male'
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
  const chosen: Sex = body === 'female' ? 'female' : 'male'
  if (chosen !== sex && busy) changed()
  sex = chosen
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
  say('')
  try {
    await player.load(next.id, sex, next.muscles.map((m) => m.share))
    if (current === next) void offer()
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
    items.push(...shown.map(link))
  }
  const count = shown.length === 1 ? '1 exercise' : `${shown.length} exercises`
  $('count').textContent = place === 'home' ? `${count} · no equipment` : place === 'office' ? `${count} · chair, desk or wall` : count
  $('list').replaceChildren(...items)
  mark()
}

/** What the save button keeps for each place: a gym holds far too much, so only its week plan. */
function toSave() {
  if (place !== 'gym') return here().map((e) => e.id)
  const plan = pickPlan(upToLevel(exercises), level.value)
  return PLAN.flatMap((d) => plan.get(d.id)!.flatMap((g) => g.exercises.map((e) => e.id)))
}

const saveButton = $<HTMLButtonElement>('save')
const what = () => (place === 'gym' ? 'gym week plan' : `${PLACE_NAMES[place].toLowerCase()} workouts`)
let busy = false

/** Shows the save button for the place, with how much of it is saved already. */
async function offer() {
  if (!canSave || busy) return
  const ids = toSave()
  const asked = `${place} ${level.value} ${sex}`
  const kept = await countSaved(ids, sex)
  // The place may have changed while counting.
  if (asked !== `${place} ${level.value} ${sex}` || busy) return
  saveButton.hidden = false
  saveButton.disabled = kept === ids.length
  saveButton.classList.toggle('done', kept === ids.length)
  saveButton.textContent =
    kept === ids.length
      ? `✓ ${PLACE_NAMES[place]} saved, works offline`
      : `Save ${what()} offline (${kept ? `${kept} / ` : ''}${ids.length})`
}

saveButton.onclick = async () => {
  busy = true
  saveButton.disabled = true
  const label = what()
  await saveAll(toSave(), sex, (kept, total) => {
    saveButton.textContent = `Saving ${label}… ${kept} / ${total}`
  })
  busy = false
  void offer()
}

/** A new place, level or body: the running save stops, and the button shows the new choice. */
function changed() {
  if (busy) stopSaving()
  busy = false
  void offer()
}

function choose(next: Place) {
  place = next
  localStorage.setItem('place', place)
  for (const b of document.querySelectorAll<HTMLElement>('[data-place]')) {
    b.setAttribute('aria-pressed', String(b.dataset.place === place))
  }
  days()
  muscles()
  list()
  changed()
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
search.oninput = filter.onchange = list
level.onchange = () => {
  muscles()
  list()
  changed()
}
day.onchange = () => {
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
