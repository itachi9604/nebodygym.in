import '@fontsource-variable/roboto-mono/wght.css'
import { LEVELS, levelOf, type Level } from './levels'
import { registerWorker, saveInBackground } from './offline'
import { PLAN, dayName, pickPlan } from './plan'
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
  sex = body === 'female' ? 'female' : 'male'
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
    if (current === next) save()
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

/** Lists only the muscle groups that have exercises at the chosen level. */
function muscles() {
  const pool = exercises.filter((e) => !level.value || e.level === level.value)
  const plan = PLAN.find((d) => d.id === day.value)
  // On a day of the plan, the choice is between the two groups of that day.
  const names = plan ? plan.groups.map((g) => g.label) : [...new Set(pool.flatMap((e) => e.muscles.map((m) => m.name)))].sort()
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

function heading(text: string) {
  const item = document.createElement('li')
  item.className = 'group'
  item.textContent = text
  return item
}

function list() {
  const words = search.value.toLowerCase().split(/\s+/)
  const named = (e: Exercise) => words.every((w) => e.name.toLowerCase().includes(w))
  const pool = exercises.filter((e) => !level.value || e.level === level.value)
  const items: HTMLLIElement[] = []
  if (day.value) {
    // A plan at a level also uses easier exercises, so that an advanced plan still has curls.
    // It is picked before searching, so that searching does not change it.
    const upTo = LEVELS.indexOf(level.value as Level)
    const allowed = upTo < 0 ? exercises : exercises.filter((e) => LEVELS.indexOf(e.level) <= upTo)
    const groups = pickPlan(allowed, level.value).get(day.value)!
    shown = []
    for (const { group, exercises: picked } of groups) {
      if (filter.value && filter.value !== group.label) continue
      const hits = picked.filter(named)
      if (!hits.length) continue
      items.push(heading(group.label), ...hits.map(link))
      shown.push(...hits)
    }
  } else {
    shown = pool.filter((e) => named(e) && (!filter.value || e.muscles.some((m) => m.name === filter.value)))
    items.push(...shown.map(link))
  }
  $('count').textContent = shown.length === 1 ? '1 exercise' : `${shown.length} exercises`
  $('list').replaceChildren(...items)
  mark()
}

/** The exercises of the whole week at the chosen level, with the chosen day first. */
function week() {
  const upTo = LEVELS.indexOf(level.value as Level)
  const allowed = upTo < 0 ? exercises : exercises.filter((e) => LEVELS.indexOf(e.level) <= upTo)
  const plan = pickPlan(allowed, level.value)
  const days = [...PLAN].sort((a, b) => Number(b.id === day.value) - Number(a.id === day.value))
  return days.flatMap((d) => plan.get(d.id)!.flatMap((g) => g.exercises.map((e) => e.id)))
}

let saving = ''

/** Saves the week plan on the phone in the background, after the exercise on screen has loaded. */
function save() {
  const ids = [current?.id ?? '', ...week()].filter(Boolean)
  const key = `${sex} ${level.value} ${day.value}`
  if (key === saving) return
  saving = key
  void saveInBackground(ids, sex, (kept, total) => {
    const shown = $('saved')
    shown.hidden = false
    shown.textContent = kept >= total ? 'Week plan saved on this device' : `Saving week plan on this device: ${kept} / ${total}`
  })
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
level.onchange = day.onchange = () => {
  muscles()
  list()
  save()
}
for (const d of PLAN) day.add(new Option(dayName(d), d.id))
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

fetch(`${import.meta.env.BASE_URL}catalog.json`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((all: Omit<Exercise, 'level'>[]) => {
    exercises = all.map((e) => ({ ...e, level: levelOf(e) }))
    muscles()
    list()
    return open()
  })
  .catch((error) => {
    console.error(error)
    say('The exercise list could not be loaded.')
  })
