// The window for making and changing the user's own week plan: a name, and exercises for each day of the week.

import { deleteMyPlan, myPlans, newPlanId, saveMyPlan } from './my-plans'
import { WEEK, WEEKDAYS, type MyPlan, type Weekday } from './plan'

interface Item {
  id: string
  name: string
  muscles: { name: string }[]
}

interface Editor {
  /** All exercises, to add from. */
  exercises: () => Item[]
  saved(id: string): void
  deleted(id: string, plan: MyPlan): void
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}
const button = (text: string, onclick: () => void, label = '') => {
  const b = make('button', text)
  b.type = 'button'
  b.onclick = onclick
  if (label) b.setAttribute('aria-label', label)
  return b
}

const LONG: Record<Weekday, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
const SHORT: Record<Weekday, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }

let editor: Editor
let planId = ''
let days: Record<Weekday, string[]>
let active: Weekday = 'mon'

const dialog = () => $<HTMLDialogElement>('editor-dialog')

export function initEditor(e: Editor) {
  editor = e
  $('editor-search').oninput = results
  $('editor-name').oninput = () => ($('editor-error').hidden = true)
  $('editor-save').onclick = save
  // Deleting asks nothing: a message offers Undo instead.
  $('editor-delete').onclick = () => {
    const mine = myPlans()[planId]
    deleteMyPlan(planId)
    dialog().close()
    if (mine) editor.deleted(planId, mine)
  }
  dialog().onclick = (event) => {
    if (event.target === dialog() || (event.target as HTMLElement).closest('[data-close]')) dialog().close()
  }
}

/** Opens the editor on a plan of the user, or on a new one without an id. */
export function openEditor(id?: string) {
  const existing = id ? myPlans()[id] : undefined
  planId = existing ? id! : newPlanId()
  days = Object.fromEntries(WEEKDAYS.map((d) => [d, [...(existing?.days[d] ?? [])]])) as Record<Weekday, string[]>
  // Start on today, so a new plan begins where the user is in the week.
  active = WEEK[new Date().getDay()] as Weekday
  $('editor-title').textContent = existing ? 'Edit your plan' : 'Create your own plan'
  $<HTMLInputElement>('editor-name').value = existing?.name ?? ''
  $<HTMLInputElement>('editor-search').value = ''
  $('editor-delete').hidden = !existing
  $('editor-error').hidden = true
  render()
  dialog().showModal()
}

const nameOf = (id: string) => editor.exercises().find((e) => e.id === id)?.name ?? id

function render() {
  $('editor-week').replaceChildren(
    ...WEEKDAYS.map((d) => {
      const b = button('', () => {
        active = d
        render()
      })
      b.setAttribute('role', 'tab')
      b.setAttribute('aria-selected', String(d === active))
      b.setAttribute('aria-label', `${LONG[d]}: ${days[d].length ? `${days[d].length} exercises` : 'rest day'}`)
      if (days[d].length) b.classList.add('has')
      b.append(make('span', SHORT[d]), make('small', days[d].length ? String(days[d].length) : '–'))
      return b
    }),
  )
  const list = days[active]
  $('editor-day').textContent = list.length ? `${LONG[active]} · ${list.length === 1 ? '1 exercise' : `${list.length} exercises`}` : `${LONG[active]} · rest day`
  $('editor-list').replaceChildren(
    ...list.map((id, i) => {
      const item = make('li')
      const move = (by: number) => () => {
        ;[list[i], list[i + by]] = [list[i + by], list[i]]
        render()
      }
      const up = button('↑', move(-1), `Move ${nameOf(id)} up`)
      const down = button('↓', move(1), `Move ${nameOf(id)} down`)
      up.disabled = i === 0
      down.disabled = i === list.length - 1
      const remove = button('✕', () => {
        list.splice(i, 1)
        render()
        results()
      }, `Remove ${nameOf(id)}`)
      item.append(make('span', nameOf(id)), up, down, remove)
      return item
    }),
  )
  if (!list.length) $('editor-list').append(make('li', 'No exercises yet. Search below to add some; a day without exercises is a rest day.', 'empty'))
  $<HTMLInputElement>('editor-search').placeholder = `Add an exercise to ${LONG[active]}`
  results()
}

/** Up to eight exercises for the search, by name or muscle, leaving out the ones the day has. */
function results() {
  const box = $('editor-results')
  const text = $<HTMLInputElement>('editor-search').value.trim().toLowerCase()
  if (!text) return box.replaceChildren()
  const words = text.split(/\s+/)
  const hits = editor
    .exercises()
    .filter((e) => !days[active].includes(e.id) && words.every((w) => e.name.toLowerCase().includes(w) || e.muscles.some((m) => m.name.toLowerCase().includes(w))))
    .slice(0, 8)
  box.replaceChildren(
    ...hits.map((e) => {
      const b = button('', () => {
        if (days[active].length >= 40) return
        days[active].push(e.id)
        render()
      }, `Add ${e.name} to ${LONG[active]}`)
      b.append(make('span', `+ ${e.name}`), make('small', e.muscles[0]?.name ?? ''))
      const item = make('li')
      item.append(b)
      return item
    }),
  )
  if (!hits.length) box.append(make('li', 'No exercise matches. Try another word.', 'none'))
}

function save() {
  const name = $<HTMLInputElement>('editor-name').value.trim()
  const error = $('editor-error')
  const problem = !name ? 'Give your plan a name.' : !WEEKDAYS.some((d) => days[d].length) ? 'Add at least one exercise to a day.' : ''
  error.textContent = problem
  error.hidden = !problem
  if (problem) return $(!name ? 'editor-name' : 'editor-search').focus()
  saveMyPlan(planId, { name: name.slice(0, 40), days: Object.fromEntries(WEEKDAYS.filter((d) => days[d].length).map((d) => [d, days[d]])) })
  dialog().close()
  editor.saved(planId)
}
