import '@fontsource-variable/roboto-mono/wght.css'
import { LEVELS, levelOf, type Level } from './levels'
import { registerWorker } from './offline'
import { favourites, isFavourite, toggleFavourite } from './favourites'
import { DESK_BREAK, PLACES, PLACE_NAMES, fits, type Place } from './places'
import { PLANS, dayName, dayOn, dayTitle, daysLeft, fromMyPlan, groupsOf, nextDay, pickPlan, type Day, type Plan } from './plan'
import { myPlans, saveMyPlan } from './my-plans'
import { initEditor, openEditor } from './plan-editor'
import { session, syncNow, syncState } from './account'
import { bodyChoice, open as openAccount, renderSyncBox, syncLine } from './account-view'
import { applyBackup, exportBackup, readBackup } from './backup'
import { CHANGED, SYNCED, notifyChange } from './changes'
import { initHome, renderHome } from './home'
import { toast } from './toast'
import { drawWeightChart } from './chart'
import { clearLog, dayDate, dayKey, daysInYear, doneToday, exercisesOn, months, readBody, readLog, readWeights, setBodyWeight, setWeight, streak, toggleDone, weighIns, weightOn, writeBody, writeLog, writeWeights, yearStart } from './progress'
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
const PAUSE_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/></svg>'
const PLAY_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 4.8v14.4a1 1 0 0 0 1.5.86l11.2-7.2a1 1 0 0 0 0-1.72L9.5 3.94A1 1 0 0 0 8 4.8Z"/></svg>'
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
/** The built-in plans and the user's own. */
const allPlans = (): Plan[] => [...PLANS, ...Object.entries(myPlans()).map(([id, mine]) => fromMyPlan(id, mine))]
const findPlan = (id: string | null) => allPlans().find((p) => p.id === id) ?? PLANS[0]
/** The week plan. Remembered on this device. */
let plan = findPlan(localStorage.getItem('plan'))
// The level is remembered on this device too.
level.value = LEVELS.find((l) => l === localStorage.getItem('level')) ?? ''
/** The last exercises opened, newest first. */
const RECENT = 'recent'
const recent = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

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
  const playing = player.playing
  const play = $('play')
  // The icon shows what a tap does: pause while it plays, play while it is paused.
  if (play.dataset.state !== String(playing)) {
    play.dataset.state = String(playing)
    play.innerHTML = playing ? PAUSE_ICON : PLAY_ICON
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    play.title = playing ? 'Pause' : 'Play'
  }
}

async function open() {
  const [id, body] = location.hash.slice(1).split('/')
  // Back to an address without an exercise: the start screen, over the exercise that is open.
  if (!id && current) return showHome(true)
  const next = exercises.find((e) => e.id === id) ?? exercises[0]
  if (id === next.id) {
    showHome(false)
    localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((r) => r !== id)].slice(0, 12)))
  }
  // The body in the address wins only on the first open, for shared links. After that the chosen body wins,
  // also over an older address that Back or Forward returns to, and the address is corrected to match.
  if (!opened && (body === 'female' || body === 'male')) sex = body
  opened = true
  localStorage.setItem('sex', sex)
  if (id === next.id && body !== sex) history.replaceState(null, '', `#${id}/${sex}`)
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
  // A note on the 3D view while its files download. Only after a moment, so a saved exercise does not flash it.
  clearTimeout(loadingTimer)
  loadingTimer = window.setTimeout(() => ($('loading').hidden = false), 300)
  try {
    await player.load(next.id, sex, next.muscles.map((m) => m.share))
  } catch (error) {
    if (current !== next || (error instanceof DOMException && error.name === 'AbortError')) return
    console.error(error)
    say('This exercise could not be loaded. Check your connection and try again.')
  } finally {
    if (current === next) {
      clearTimeout(loadingTimer)
      $('loading').hidden = true
    }
  }
}

let loadingTimer = 0
/** Whether an exercise was opened yet on this page. */
let opened = false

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
  // "All exercises", then the days of the chosen plan under its name.
  const days = document.createElement('optgroup')
  days.label = plan.name
  days.append(...plan.days.map((d) => new Option(dayName(d, place === 'home'), d.id)))
  day.replaceChildren(new Option('All exercises', ''), days)
  // The office has a short break instead of a week plan.
  day.hidden = place === 'office'
  day.value = place === 'office' || !plan.days.some((d) => d.id === keep) ? '' : keep
}

/** Lists only the muscle groups that have exercises at the chosen place and level. */
function muscles() {
  const pool = here().filter((e) => !level.value || e.level === level.value)
  const chosen = plan.days.find((d) => d.id === day.value)
  // On a day of the plan, the choice is between the groups of that day.
  const names = chosen
    ? groupsOf(chosen, place === 'home').map((g) => g.label)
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
    const chosen = plan.days.find((d) => d.id === day.value)
    const groups = chosen ? planDay(chosen) : []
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
  workbar()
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
  const id = current.id
  const done = toggleDone(id)
  marks()
  if (!done) return
  toast('Marked done', () => {
    toggleDone(id)
    marks()
  })
  // The last one of the workout: a moment to mark it.
  if (workout?.ids.length && workout.ids.every(doneToday)) complete()
}

/**
 * The workout being followed: a day of the plan, or the desk break. The exercise screen shows where the
 * user is in it, and the next exercise once this one is done. Empty while browsing.
 */
let workout: { ids: string[]; title: string } | null = null

function workbar() {
  const at = workout && current ? workout.ids.indexOf(current.id) : -1
  const box = $('session')
  const nextUp = $<HTMLButtonElement>('next-up')
  box.hidden = at < 0
  nextUp.hidden = true
  if (!workout || !current || at < 0) return
  const ids = workout.ids
  box.textContent = `${at + 1} of ${ids.length}`
  box.title = `${workout.title}: ${ids.filter(doneToday).length} of ${ids.length} done`
  // The next one not done yet, after this one and round to the start.
  const next = [...ids.slice(at + 1), ...ids.slice(0, at)].map((id) => exercises.find((e) => e.id === id)).find((e) => e && !doneToday(e.id))
  if (!next || !doneToday(current.id)) return
  nextUp.hidden = false
  nextUp.textContent = `Next: ${next.name}`
  nextUp.setAttribute('aria-label', `Next exercise: ${next.name}`)
  nextUp.onclick = () => go(next.id)
}

const completeDialog = $<HTMLDialogElement>('complete')
function complete() {
  if (!workout) return
  const days = streak()
  $('complete-text').textContent = `${workout.title} · ${workout.ids.length === 1 ? '1 exercise' : `${workout.ids.length} exercises`} done.${days > 1 ? ` ${days}-day streak 🔥` : ''}`
  completeDialog.showModal()
}
completeDialog.onclick = (event) => {
  if (event.target === completeDialog || (event.target as HTMLElement).closest('[data-close]')) completeDialog.close()
}
$('complete-home').onclick = () => {
  completeDialog.close()
  $('logo').click()
}

/** The day shown under the calendar, and the month the calendar shows. Both start at today when the window opens. */
let picked = dayKey()
let shownMonth = new Date()

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}) => Object.assign(document.createElement(tag), props)
const longDate = (day: string) => dayDate(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** Fills the progress window: counts, the last twelve months, a month calendar, and the exercises of the chosen day. */
function report() {
  renderSyncBox()
  const today = dayKey()
  const log = readLog()
  const stat = (value: number, label: string) => {
    const box = el('div')
    box.append(el('strong', { textContent: String(value) }), el('span', { textContent: label }))
    return box
  }
  $('stats').replaceChildren(stat(exercisesOn(today).length, 'done today'), stat(streak(), 'day streak'), stat(daysInYear(), 'days, past year'))

  // Twelve months: a tap shows that month in the calendar.
  const year = months()
  const most = Math.max(1, ...year.map((m) => m.days))
  $('months').replaceChildren(
    ...year.map(({ first, days }) => {
      const button = el('button', { className: days ? 'some' : '' })
      button.title = `${first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}: ${days} ${days === 1 ? 'day' : 'days'}`
      button.setAttribute('aria-label', button.title)
      button.setAttribute('aria-pressed', String(first.getFullYear() === shownMonth.getFullYear() && first.getMonth() === shownMonth.getMonth()))
      const bar = el('i')
      bar.style.height = `${(100 * days) / most}%`
      button.append(bar, first.toLocaleDateString(undefined, { month: 'narrow' }))
      button.onclick = () => {
        shownMonth = first
        report()
      }
      return button
    }),
  )

  // The calendar of one month, Monday first. Days outside the last year, or still to come, cannot be chosen.
  const first = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1, 12)
  $('month-name').textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const oldest = new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1)
  $<HTMLButtonElement>('month-back').disabled = first <= oldest
  $<HTMLButtonElement>('month-next').disabled = first.getFullYear() === new Date().getFullYear() && first.getMonth() === new Date().getMonth()
  const monday = new Date(2024, 0, 1, 12)
  $('weekdays').replaceChildren(
    ...Array.from({ length: 7 }, (_, i) => el('span', { textContent: new Date(monday.getTime() + i * 864e5).toLocaleDateString(undefined, { weekday: 'narrow' }) })),
  )
  const blanks = (first.getDay() + 6) % 7
  // This month ends with the week of today: the weeks still to come would only be empty.
  const now = new Date()
  const thisMonth = first.getFullYear() === now.getFullYear() && first.getMonth() === now.getMonth()
  const monthLength = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const length = thisMonth ? Math.min(monthLength, now.getDate() + 6 - ((blanks + now.getDate() - 1) % 7)) : monthLength
  const from = yearStart()
  const cells: HTMLElement[] = Array.from({ length: blanks }, () => el('span'))
  for (let d = 1; d <= length; d++) {
    const day = dayKey(new Date(first.getFullYear(), first.getMonth(), d, 12))
    const count = log[day]?.length ?? 0
    const button = el('button', { textContent: String(d) })
    button.className = [count ? `l${count >= 6 ? 3 : count >= 3 ? 2 : 1}` : '', day === today ? 'now' : ''].join(' ')
    button.disabled = day > today || day < from
    button.setAttribute('aria-pressed', String(day === picked))
    button.setAttribute('aria-label', `${longDate(day)}: ${count} ${count === 1 ? 'exercise' : 'exercises'}`)
    button.onclick = () => {
      picked = day
      report()
    }
    cells.push(button)
  }
  $('dates').replaceChildren(...cells)

  // The chosen day: its exercises, their weights, and a way to take one away.
  $('day-title').textContent = picked === today ? 'Today' : longDate(picked)
  const items = exercisesOn(picked).map((id) => {
    const item = el('li')
    const name = exercises.find((e) => e.id === id)?.name ?? id
    const undo = el('button', { textContent: 'Remove' })
    undo.setAttribute('aria-label', `Remove ${name}`)
    undo.onclick = () => {
      const day = picked
      const kg = weightOn(id, day)
      toggleDone(id, day)
      marks()
      toast(`Removed ${name}`, () => {
        toggleDone(id, day)
        if (kg !== undefined) setWeight(id, kg, day)
        marks()
      })
    }
    const kg = weightOn(id, picked)
    const weight = el('button', { className: kg === undefined ? 'weight' : 'weight set', textContent: kg === undefined ? 'Weight' : `${kg} kg` })
    weight.setAttribute('aria-label', kg === undefined ? `Add weight for ${name}` : `Weight for ${name}: ${kg} kg. Change`)
    weight.onclick = () => keypad(id, name, picked)
    item.append(weight, el('span', { textContent: name }), undo)
    return item
  })
  if (!items.length)
    items.push(
      el('li', {
        className: 'empty',
        textContent: picked === today ? 'Nothing yet. Tap “Mark done” on an exercise when you finish it.' : 'No exercises on this day.',
      }),
    )
  $('today').replaceChildren(...items)
  bodyReport()
}

/** The body weight: the latest weigh-in, the weigh-in of the day chosen in the calendar, and the graph when it is open. */
function bodyReport() {
  const all = weighIns()
  const latest = all.at(-1)
  const today = dayKey()
  const shortDay = (day: string) => dayDate(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  $('body-latest').textContent = latest
    ? `Latest: ${latest.kg} kg, ${latest.day === today ? 'today' : longDate(latest.day)}`
    : 'No weigh-ins yet. Add your weight to follow it over time.'

  // The chosen day: its weight with a way to take it out, or a note that there is none.
  const chosen = all.find((w) => w.day === picked)
  const row = el('li')
  if (chosen) {
    const remove = el('button', { textContent: 'Remove' })
    remove.setAttribute('aria-label', `Remove the weight of ${longDate(picked)}, ${chosen.kg} kg`)
    remove.onclick = () => {
      const day = picked
      setBodyWeight(null, day)
      bodyReport()
      toast(`Removed ${chosen.kg} kg`, () => {
        setBodyWeight(chosen.kg, day)
        bodyReport()
      })
    }
    row.append(el('span', { textContent: picked === today ? 'Today' : shortDay(picked) }), el('strong', { textContent: `${chosen.kg} kg` }), remove)
  } else if (picked !== today) {
    row.className = 'empty'
    row.textContent = `No weigh-in on ${shortDay(picked)}.`
  }
  $('body-list').replaceChildren(...(row.childNodes.length ? [row] : []))
  const when = picked === today ? '' : ` for ${dayDate(picked).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
  $('body-add').textContent = chosen ? (picked === today ? 'Change today’s weight' : `Change weight${when}`) : `Add weight${when}`

  if ($('body-view').hidden) return
  if (all.length >= 2) drawWeightChart($('body-chart'), all.map(({ day, kg }) => ({ date: dayDate(day), kg })))
  else $('body-chart').replaceChildren(el('p', { textContent: all.length ? 'Add one more weigh-in, on another day, to see the graph.' : 'No weigh-ins yet.' }))
}

$('body-graph').onclick = () => {
  const open = $('body-view').hidden
  $('body-view').hidden = !open
  $('body-graph').setAttribute('aria-expanded', String(open))
  $('body-graph').textContent = open ? 'Hide weight graph' : 'Show weight graph'
  bodyReport()
}
$('body-add').onclick = () => bodyKeypad(picked)

$('month-back').onclick = () => {
  shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() - 1, 1, 12)
  report()
}
$('month-next').onclick = () => {
  shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 1, 12)
  report()
}

const pad = $<HTMLDialogElement>('keypad')
let typed = ''
let weighing = ''
let weighingDay = dayKey()
/** The keypad enters either the weight lifted in an exercise or the body weight of today. */
let padFor: 'exercise' | 'body' = 'exercise'

/** The four quick choices under the number. */
function suggest(kgs: number[]) {
  const chips = $('suggest').querySelectorAll<HTMLButtonElement>('button')
  chips.forEach((chip, i) => {
    chip.dataset.kg = String(kgs[i])
    chip.textContent = `${kgs[i]} kg`
  })
}

/** Opens the keypad for the body weight of a day. The quick choices sit around the nearest earlier weigh-in. */
function bodyKeypad(day = dayKey()) {
  padFor = 'body'
  weighingDay = day
  const all = weighIns()
  const todays = all.find((w) => w.day === day)
  const last = (all.filter((w) => w.day <= day).at(-1) ?? all.at(-1))?.kg
  typed = todays ? String(todays.kg) : ''
  $('keypad-title').textContent = 'Your weight'
  $('keypad-name').textContent = day === dayKey() ? `Today, ${dayDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` : longDate(day)
  suggest(last ? [last - 1, last - 0.5, last + 0.5, last + 1].map((kg) => Number(kg.toFixed(1))) : [50, 60, 70, 80])
  $('kg-remove').hidden = !todays
  showTyped()
  pad.showModal()
}

/** The number on the keypad, at most 999.9 kg with one decimal. */
function showTyped() {
  $('kg').textContent = `${typed || '0'} kg`
}

/** Opens the keypad for the weight of an exercise done on a day. */
function keypad(id: string, name: string, day = dayKey()) {
  padFor = 'exercise'
  $('keypad-title').textContent = 'Weight'
  suggest([1, 2.5, 5, 7.5])
  weighing = id
  weighingDay = day
  const kg = weightOn(id, day)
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
  if (padFor === 'body') setBodyWeight(kg > 0 ? kg : null, weighingDay)
  else setWeight(weighing, kg > 0 ? kg : null, weighingDay)
  pad.close()
  report()
  if (kg > 0) toast(`Saved · ${kg} kg`)
}
$('kg-remove').onclick = () => {
  const [kind, id, day] = [padFor, weighing, weighingDay]
  const before = kind === 'body' ? readBody()[day] : weightOn(id, day)
  if (kind === 'body') setBodyWeight(null, day)
  else setWeight(id, null, day)
  pad.close()
  report()
  if (before !== undefined)
    toast(`Removed ${before} kg`, () => {
      if (kind === 'body') setBodyWeight(before, day)
      else setWeight(id, before, day)
      report()
    })
}
$('keypad-close').onclick = () => pad.close()
pad.onclick = (event) => {
  if (event.target === pad) pad.close()
}

/** iPhones and iPads, in any browser: they all use Safari underneath, which clears site data after 7 days. */
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function openProgress() {
  picked = dayKey()
  shownMonth = new Date()
  report()
  // A one-time tip: shown until it is dismissed, and not inside the Home Screen app, which keeps its data.
  $('tip').hidden = !apple || installed || localStorage.getItem('tip') === 'seen'
  progress.showModal()
  covered()
}
$('track').onclick = openProgress
$('tip-ok').onclick = () => {
  localStorage.setItem('tip', 'seen')
  $('tip').hidden = true
}
$('close').onclick = () => progress.close()
progress.addEventListener('close', covered)
// A tap outside the window closes it.
progress.onclick = (event) => {
  if (event.target === progress) progress.close()
}
$('clear').onclick = () => {
  const signedIn = Boolean(session())
  if (
    !confirm(
      signedIn
        ? 'Delete your whole training history? You are signed in, so it is also deleted from your account and your other devices.'
        : 'Delete your whole training history on this device? Your account, if you have one, keeps its own copy.',
    )
  )
    return
  const saved = { log: readLog(), weights: readWeights(), body: readBody() }
  clearLog()
  marks()
  toast('History cleared', () => {
    writeLog(saved.log)
    writeWeights(saved.weights)
    writeBody(saved.body)
    marks()
  })
}

/** Saves the backup file. On a phone the share sheet offers Files, iCloud Drive or a message; elsewhere it downloads. */
$('export').onclick = async () => {
  const { name, text } = exportBackup()
  const file = new File([text], name, { type: 'application/json' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'nebodygym backup' })
      return
    } catch (error) {
      // Closing the share sheet is not an error; anything else falls back to a download.
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  const link = el('a', { href: URL.createObjectURL(file), download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

$('import').onclick = () => $<HTMLInputElement>('import-file').click()
$<HTMLInputElement>('import-file').onchange = async (event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const plan = readBackup(await file.text())
  if (!plan) return alert('This file is not a nebodygym backup.')
  if (!plan.entries && !plan.weights && !plan.body && !plan.favourites) return alert('Everything in this backup is on this device already.')
  const parts = [
    plan.entries && `${plan.entries} logged ${plan.entries === 1 ? 'exercise' : 'exercises'}${plan.days ? ` on ${plan.days} new ${plan.days === 1 ? 'day' : 'days'}` : ''}`,
    plan.weights && `${plan.weights} exercise ${plan.weights === 1 ? 'weight' : 'weights'}`,
    plan.body && `${plan.body} ${plan.body === 1 ? 'weigh-in' : 'weigh-ins'}`,
    plan.favourites && `${plan.favourites} ${plan.favourites === 1 ? 'favourite' : 'favourites'}`,
  ].filter(Boolean)
  if (!confirm(`Add ${parts.join(', ')} from this backup? What is on this device now stays.`)) return
  applyBackup(plan)
  marks()
  report()
  if (onlyFavourites) list()
}

// After a sync the lists, ticks, hearts and the progress window show what came in.
addEventListener(SYNCED, () => {
  renderSyncBox()
  corner()
  if (exercises.length) refreshPlan()
  // The body chosen on another device.
  const synced = localStorage.getItem('sexChoice')
  if (synced === 'male' || synced === 'female') showSex(synced)
  home()
  if (!exercises.length) return
  marks()
  if (onlyFavourites) list()
  if (progress.open) report()
})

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
  home()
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
  localStorage.setItem('level', level.value)
  muscles()
  list()
  // Choosing a day in the menu follows that day as a workout; "All exercises" is browsing.
  const chosen = plan.days.find((d) => d.id === day.value)
  workout = chosen ? { ids: todays(chosen).map((e) => e.id), title: plan.custom ? plan.name : dayTitle(chosen, place === 'home') } : null
  marks()
  home()
}
for (const b of document.querySelectorAll<HTMLElement>('[data-place]')) {
  b.onclick = () => choose(b.dataset.place as Place)
}
for (const b of document.querySelectorAll<HTMLElement>('[data-sex]')) {
  b.onclick = () => chooseSex(b.dataset.sex as Sex)
}

/**
 * The body chosen by hand: remembered, and synced with the account ('sexChoice'), so every device shows it.
 * A body in a shared link only changes what this device shows.
 */
function chooseSex(next: Sex) {
  localStorage.setItem('sexChoice', next)
  notifyChange()
  showSex(next)
}
function showSex(next: Sex) {
  if (next === sex) return press()
  // On the start screen (the Account window is opened from there), stay on it: the next exercise opens with this body.
  if (!current || !homeView.hidden) {
    sex = next
    localStorage.setItem('sex', sex)
    return press()
  }
  sex = next
  history.replaceState(null, '', `#${current.id}/${next}`)
  void open()
}
bodyChoice.get = () => sex
bodyChoice.set = chooseSex

/** Top right of the player: signed out, the body switch with Home below it; signed in, only Home (the body is in the Account window). */
function corner() {
  $('sex').hidden = Boolean(session())
}
$('corner-home').onclick = () => $('logo').click()
corner()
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
  covered()
}

/** On a phone the menu and the progress window cover the 3D view: it stops drawing until they close. */
function covered() {
  player.hold(!homeView.hidden || (phone.matches && (document.body.classList.contains('menu') || progress.open)))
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

// ---- The start screen ----

const homeView = $('home')

function showHome(on: boolean) {
  if (homeView.hidden === !on) return
  homeView.hidden = !on
  document.body.classList.toggle('home', on)
  if (on) {
    menu(false)
    home()
    homeView.scrollTop = 0
    document.title = 'nebodygym.in · 3D Exercises'
  } else if (current) document.title = `${current.name} · nebodygym.in`
  covered()
}

const byIds = (ids: string[]) => ids.map((id) => exercises.find((e) => e.id === id)).filter((e): e is Exercise => Boolean(e))

/** Today's exercises of the plan at the chosen place and level. */
function todays(d: Day | undefined) {
  return d ? planDay(d).flatMap((g) => g.exercises) : []
}

/** The exercises of a day: the user's own as they chose them, anywhere; a built-in plan's for the place and level. */
function planDay(d: Day) {
  if (d.exercises) return [{ group: d.groups[0], exercises: byIds(d.exercises) }]
  return pickPlan(plan, upToLevel(here()), level.value, place === 'home').get(d.id) ?? []
}

/** Picks up a change to the plan made here or on another device, or its deletion. */
function refreshPlan() {
  const fresh = findPlan(plan.id)
  if (JSON.stringify(fresh) === JSON.stringify(plan)) return
  plan = fresh
  days()
  muscles()
  list()
}

/** Draws the start screen, when it is open. */
function home() {
  if (homeView.hidden) return
  const me = session()
  const today = dayOn(plan)
  // At the office the plan is the desk break, on any day.
  const picked = place === 'office' ? byIds(DESK_BREAK) : todays(today)
  renderHome({
    username: me?.username,
    synced: Boolean(me) && syncState() === 'idle',
    syncLine: syncLine(),
    place: PLACE_NAMES[place],
    level: level.value ? level.value[0].toUpperCase() + level.value.slice(1) : 'All levels',
    // The chosen level and the easier ones, like the plans: searching "curl" should find the plain curls too.
    pool: upToLevel(here()),
    favourites: byIds(favourites()),
    recent: byIds(recent()),
    plan,
    office: place === 'office',
    today,
    // The user's own plan goes by its name ("Leg day today"); a built-in one by the day's muscles.
    todayTitle: today ? (plan.custom ? plan.name : dayTitle(today, place === 'home')) : '',
    todayCount: picked.length,
    todayDone: picked.filter((e) => doneToday(e.id)).length,
    next: nextDay(plan),
    left: daysLeft(plan),
    home: place === 'home',
    stats: { today: exercisesOn(dayKey()).length, streak: streak(), year: daysInYear() },
  })
}

/** Opens the list on a day of the plan (or the desk break at the office), at the first exercise not done yet. */
function startDay(d: Day | undefined) {
  showFavourites(false)
  search.value = ''
  filter.value = ''
  day.value = place === 'office' || !d ? '' : d.id
  muscles()
  list()
  workout = place === 'office' || !d ? { ids: DESK_BREAK.slice(), title: 'Desk break' } : { ids: todays(d).map((e) => e.id), title: plan.custom ? plan.name : dayTitle(d, place === 'home') }
  if (place !== 'office' && !d) workout = null
  const next = (workout ? byIds(workout.ids) : shown).find((e) => !doneToday(e.id)) ?? shown[0]
  if (next) show3d(next.id)
  marks()
}

function explore(options: { search?: string; favourites?: boolean } = {}) {
  workout = null
  showFavourites(Boolean(options.favourites))
  search.value = options.search ?? ''
  filter.value = ''
  day.value = ''
  muscles()
  list()
  $('list').scrollTop = 0
  showHome(false)
  if (!location.hash && current) history.pushState(null, '', `#${current.id}/${sex}`)
  menu(true)
}

const whereDialog = $<HTMLDialogElement>('where-dialog')
const plansDialog = $<HTMLDialogElement>('plans-dialog')

/** The level buttons in the place and level window. */
function levels() {
  for (const b of document.querySelectorAll<HTMLElement>('[data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === level.value))
}
for (const b of document.querySelectorAll<HTMLElement>('[data-level]')) {
  b.onclick = () => {
    level.value = b.dataset.level!
    level.dispatchEvent(new Event('change'))
    levels()
  }
}

function choosePlan(p: Plan) {
  plan = p
  localStorage.setItem('plan', p.id)
  days()
  muscles()
  list()
  home()
}

function plans() {
  const icon = $('plan-row').querySelector('.ico')!.innerHTML
  $('plans').replaceChildren(
    ...allPlans().map((p) => {
      const b = el('button', { type: 'button', className: 'plan' })
      b.setAttribute('aria-pressed', String(p.id === plan.id))
      const text = el('span')
      text.append(el('b', { textContent: p.name }), el('small', { textContent: `${p.days.length} days per week · ${p.about}` }))
      b.append(Object.assign(el('span', { className: 'ico' }), { innerHTML: icon }), text, el('i', { textContent: p.id === plan.id ? '✓' : '›' }))
      b.onclick = () => {
        plansDialog.close()
        choosePlan(p)
      }
      const item = el('li')
      item.append(b)
      // The user's own plans can be changed.
      if (p.custom) {
        const edit = el('button', { type: 'button', className: 'edit', textContent: '✎' })
        edit.setAttribute('aria-label', `Edit ${p.name}`)
        edit.title = 'Edit'
        edit.onclick = () => {
          plansDialog.close()
          openEditor(p.id)
        }
        item.append(edit)
      }
      return item
    }),
  )
  plansDialog.showModal()
}

for (const dialog of [whereDialog, plansDialog]) {
  dialog.onclick = (event) => {
    if (event.target === dialog || (event.target as HTMLElement).closest('[data-close]')) dialog.close()
  }
}

/** Leaves the start screen for an exercise. The address changes, so Back returns to the start screen. */
function show3d(id: string) {
  if (location.hash === `#${id}/${sex}`) showHome(false)
  else go(id)
}

$('new-plan').onclick = () => {
  plansDialog.close()
  openEditor()
}
initEditor({
  exercises: () => exercises,
  saved: (id) => {
    choosePlan(findPlan(id))
    toast('Plan saved')
  },
  deleted: (id, mine) => {
    // The saved choice: the plan in use has already fallen back to the first one when the deletion was noticed.
    const wasChosen = localStorage.getItem('plan') === id
    if (wasChosen) choosePlan(PLANS[0])
    toast(`Deleted ${mine.name}`, () => {
      saveMyPlan(id, mine)
      if (wasChosen) choosePlan(findPlan(id))
    })
  },
})

initHome({
  open: show3d,
  explore,
  startDay,
  where: () => {
    levels()
    whereDialog.showModal()
  },
  plans,
  track: openProgress,
  addWeight: () => bodyKeypad(),
  weights: () => {
    openProgress()
    if ($('body-view').hidden) $('body-graph').click()
    $('body').scrollIntoView({ block: 'start' })
  },
  account: () => openAccount(session() ? 'manage' : 'login'),
})
$('logo').onclick = () => {
  if (location.hash) history.pushState(null, '', location.pathname)
  showHome(true)
}
// Any saved change (done, weight, favourite) or a closed account window shows on the start screen.
addEventListener(CHANGED, () => {
  refreshPlan()
  home()
})
$('account').addEventListener('close', () => {
  corner()
  home()
})

registerWorker()

// Opened from the home screen: start at the beginning, even if the phone saved the address of an exercise.
const installed =
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
if (installed && location.hash && !sessionStorage.getItem('started')) history.replaceState(null, '', location.pathname)
sessionStorage.setItem('started', '1')
// A fresh open starts on the start screen; a shared link goes straight to its exercise.
if (!location.hash) showHome(true)

fetch(`${import.meta.env.BASE_URL}catalog.json`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((all: Omit<Exercise, 'level'>[]) => {
    exercises = all.map((e) => ({ ...e, level: levelOf(e) }))
    choose(place)
    levels()
    // Signed in on this device: bring in what changed elsewhere.
    void syncNow()
    return open()
  })
  .catch((error) => {
    console.error(error)
    say('The exercise list could not be loaded.')
  })
