// The account box in the progress window, and the account window: sign in, create an account, forgot password,
// the recovery code, change password, sign out and delete.

import { ApiError, changePassword, deleteAccount, lastSynced, logIn, recover, session, signOut, signUp, syncNow, syncState } from './account'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const button = (text: string, onclick: () => void, className = '') => el('button', { type: 'button', textContent: text, className, onclick })

const dialog = () => $<HTMLDialogElement>('account')
const body = () => $('account-body')

/** "just now", "5 minutes ago", "yesterday at 18:20" */
function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  return new Date(time).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

/** The box at the top of the progress window. */
export function renderSyncBox() {
  const status = $('sync-status')
  const actions = $('sync-actions')
  const me = session()
  if (!me) {
    status.textContent = 'Sign in to keep your progress on all your devices. Without an account it stays on this one.'
    actions.replaceChildren(button('Sign in', () => open('login'), 'primary'), button('Create account', () => open('signup')))
    return
  }
  const state = syncState()
  const when = lastSynced()
  const line =
    state === 'syncing'
      ? 'Syncing…'
      : state === 'offline'
        ? 'You are offline. Changes sync when you are back online.'
        : state === 'unavailable'
          ? 'The sync server is not available right now. Changes are kept on this device and sync when it is back.'
          : state === 'error'
            ? 'Sync failed. Try again in a moment.'
            : when
              ? `Synced ${ago(when)}`
              : 'Not synced yet'
  status.replaceChildren('Signed in as ', el('strong', { textContent: me.username }), ` · ${line}`)
  actions.replaceChildren(button('Sync now', () => void syncNow()), button('Account', () => open('manage')))
}

/** One line for the start screen: who is signed in and how the sync went. */
export function syncLine() {
  const me = session()
  if (!me) return 'Not signed in · your progress stays on this device'
  const state = syncState()
  const when = lastSynced()
  const line =
    state === 'syncing'
      ? 'syncing…'
      : state === 'offline'
        ? 'offline, will sync later'
        : state === 'unavailable' || state === 'error'
          ? 'sync paused, will retry'
          : when
            ? `synced ${ago(when)}`
            : 'not synced yet'
  return `Signed in as ${me.username} · ${line}`
}

/** The body shown in the player. main.ts fills these in. */
type Body = 'male' | 'female'
export const bodyChoice: { get: () => Body; set: (sex: Body) => void } = { get: () => 'male', set: () => {} }

/** Male and female, as two buttons, for the account window. */
/**
 * Male and female, as two buttons. In the Account window a tap applies at once; in the sign-up form
 * (`field` set) the choice goes into a hidden field and applies when the account is created.
 */
function bodyPicker(field = false) {
  const pair = el('div', { className: 'pair' })
  pair.setAttribute('role', 'group')
  pair.setAttribute('aria-label', 'Body')
  const input = document.createElement('input')
  input.type = 'hidden'
  input.name = 'body'
  input.value = bodyChoice.get()
  const draw = () => {
    pair.replaceChildren(
      ...(['male', 'female'] as const).map((sex) => {
        const b = button(sex === 'male' ? 'Male' : 'Female', () => {
          if (field) input.value = sex
          else bodyChoice.set(sex)
          draw()
        })
        b.setAttribute('aria-pressed', String((field ? input.value : bodyChoice.get()) === sex))
        return b
      }),
    )
  }
  draw()
  const box = document.createElement('div')
  box.className = 'body-choice'
  const label = document.createElement('span')
  label.textContent = 'Body'
  box.append(label, pair)
  if (field) box.append(input)
  return box
}

type View = 'login' | 'signup' | 'recover' | 'manage' | 'password' | 'delete'

/** Opens the account window on a view. */
export function open(view: View) {
  show(view)
  if (!dialog().open) dialog().showModal()
}

/** The few input settings the forms use. */
interface FieldOptions {
  autocapitalize?: string
  spellcheck?: boolean
  minLength?: number
  maxLength?: number
  pattern?: string
  title?: string
  placeholder?: string
}

function field(label: string, name: string, type: string, autocomplete: string, extra: FieldOptions = {}) {
  const input = document.createElement('input')
  input.name = name
  input.type = type
  input.required = true
  Object.assign(input, extra)
  // Tells password managers what to fill and what to offer to save.
  input.setAttribute('autocomplete', autocomplete)
  const wrap = document.createElement('label')
  wrap.append(label, type === 'password' ? withEye(input) : input)
  return wrap
}

const EYE =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'
const EYE_OFF =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.5M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>'

/** A password field with an eye button, so what was typed can be checked. Each new window starts hidden. */
function withEye(input: HTMLInputElement) {
  const box = document.createElement('div')
  box.className = 'password'
  const eye = document.createElement('button')
  eye.type = 'button'
  const show = (visible: boolean) => {
    input.type = visible ? 'text' : 'password'
    eye.innerHTML = visible ? EYE_OFF : EYE
    eye.setAttribute('aria-label', visible ? 'Hide password' : 'Show password')
    eye.setAttribute('aria-pressed', String(visible))
  }
  // A click on the eye must not take the cursor out of the field.
  eye.onmousedown = (event) => event.preventDefault()
  eye.onclick = () => show(input.type === 'password')
  show(false)
  box.append(input, eye)
  return box
}

/** A form that shows the server's answer as a readable error, and disables itself while it waits. */
/** What the button says while the server is working, so the window never looks stuck. */
const BUSY: Record<string, string> = {
  'Sign in': 'Signing in…',
  'Create account': 'Creating account…',
  'Set new password': 'Saving…',
  'Change password': 'Saving…',
  'Delete account and synced data': 'Deleting…',
}

function form(fields: HTMLElement[], submitText: string, action: (data: FormData) => Promise<void>, ...after: HTMLElement[]) {
  const error = el('p', { className: 'error', hidden: true, role: 'alert' })
  const submit = el('button', { type: 'submit', className: 'primary', textContent: submitText })
  const node = el('form', {}, ...fields, error, submit, ...after)
  const inputs = () => [...node.querySelectorAll('input')]
  node.onsubmit = async (event) => {
    event.preventDefault()
    error.hidden = true
    submit.disabled = true
    submit.textContent = BUSY[submitText] ?? 'Working…'
    node.setAttribute('aria-busy', 'true')
    // The values are read before the fields lock, since a read-only field still sends its value.
    const data = new FormData(node)
    for (const input of inputs()) input.readOnly = true
    try {
      await action(data)
    } catch (problem) {
      error.textContent = problem instanceof ApiError ? problem.message : 'Something went wrong. Try again.'
      error.hidden = false
    } finally {
      submit.disabled = false
      submit.textContent = submitText
      node.removeAttribute('aria-busy')
      for (const input of inputs()) input.readOnly = false
    }
  }
  return node
}

const value = (data: FormData, name: string) => String(data.get(name) ?? '')

function show(view: View) {
  const title = $('account-title')
  const me = session()
  if (view === 'login') {
    title.textContent = 'Sign in'
    body().replaceChildren(
      form(
        [field('Username', 'username', 'text', 'username', { autocapitalize: 'none', spellcheck: false }), field('Password', 'password', 'password', 'current-password')],
        'Sign in',
        async (data) => {
          await logIn(value(data, 'username').trim(), value(data, 'password'))
          done()
        },
        el('p', { textContent: 'What is on this device is added to your account, so nothing is lost.' }),
        el('div', { className: 'links' }, button('Forgot password?', () => show('recover'), 'link'), button('Create an account', () => show('signup'), 'link')),
      ),
    )
  } else if (view === 'signup') {
    title.textContent = 'Create an account'
    body().replaceChildren(
      form(
        [
          field('Username', 'username', 'text', 'username', { autocapitalize: 'none', spellcheck: false, minLength: 3, maxLength: 32, pattern: '[A-Za-z0-9._\\-]{3,32}', title: '3 to 32 letters, numbers, dots, dashes or underscores' }),
          field('Password', 'password', 'password', 'new-password', { minLength: 8 }),
          bodyPicker(true),
        ],
        'Create account',
        async (data) => {
          const result = await signUp(value(data, 'username').trim(), value(data, 'password'))
          const body = value(data, 'body')
          if (body === 'male' || body === 'female') bodyChoice.set(body)
          showCode(result.recovery!, 'Account created')
        },
        el('p', { textContent: 'At least 8 characters. Your progress on this device becomes part of the account. Synced to the nebodygym.in server; see the privacy page.' }),
        el('div', { className: 'links' }, button('I already have an account', () => show('login'), 'link'), el('a', { href: 'privacy.html', target: '_blank', textContent: 'Privacy' })),
      ),
    )
  } else if (view === 'recover') {
    title.textContent = 'Forgot password'
    body().replaceChildren(
      form(
        [
          field('Username', 'username', 'text', 'username', { autocapitalize: 'none', spellcheck: false }),
          field('Recovery code', 'recovery', 'text', 'off', { autocapitalize: 'characters', spellcheck: false, placeholder: 'XXXX-XXXX-XXXX-XXXX' }),
          field('New password', 'password', 'password', 'new-password', { minLength: 8 }),
        ],
        'Set new password',
        async (data) => {
          const result = await recover(value(data, 'username').trim(), value(data, 'recovery'), value(data, 'password'))
          showCode(result.recovery!, 'Password changed')
        },
        el('p', { textContent: 'Use the recovery code you saved when you created the account. Other devices will need to sign in again.' }),
        el('div', { className: 'links' }, button('Back to sign in', () => show('login'), 'link')),
      ),
    )
  } else if (view === 'manage' && me) {
    title.textContent = 'Account'
    body().replaceChildren(
      el('p', {}, 'Signed in as ', el('strong', { textContent: me.username })),
      bodyPicker(),
      el(
        'div',
        { className: 'stack' },
        button('Change password', () => show('password')),
        button('Sign out', async () => {
          await signOut()
          done()
        }),
        button('Delete account…', () => show('delete'), 'danger'),
      ),
      el('p', { textContent: 'Signing out keeps your progress on this device; it just stops syncing.' }),
    )
  } else if (view === 'password' && me) {
    title.textContent = 'Change password'
    body().replaceChildren(
      form(
        [field('Current password', 'current', 'password', 'current-password'), field('New password', 'password', 'password', 'new-password', { minLength: 8 })],
        'Change password',
        async (data) => {
          await changePassword(value(data, 'current'), value(data, 'password'))
          body().replaceChildren(el('p', { textContent: 'Your password is changed. Other devices will need to sign in again.' }), button('Done', done, 'primary'))
        },
        el('div', { className: 'links' }, button('Back', () => show('manage'), 'link')),
      ),
    )
  } else if (view === 'delete' && me) {
    title.textContent = 'Delete account'
    body().replaceChildren(
      form(
        [field('Your password', 'password', 'password', 'current-password')],
        'Delete account and synced data',
        async (data) => {
          await deleteAccount(value(data, 'password'))
          body().replaceChildren(el('p', { textContent: 'Your account and everything synced to it are deleted. This device keeps its own copy of your progress.' }), button('Done', done, 'primary'))
        },
        el('p', { textContent: `This deletes ${me.username} and all progress stored on the server, for good. Your other devices keep their own copy until you clear it there.` }),
        el('div', { className: 'links' }, button('Back', () => show('manage'), 'link')),
      ),
    )
    body().querySelector('.primary')?.classList.add('danger')
  } else {
    show('login')
  }
}

/** The recovery code, shown once: the only way back in without email. */
function showCode(code: string, heading: string) {
  $('account-title').textContent = heading
  const copy = button('Copy code', async () => {
    try {
      await navigator.clipboard.writeText(code)
      copy.textContent = 'Copied'
    } catch {
      copy.textContent = 'Select the code to copy it'
    }
  })
  body().replaceChildren(
    el('p', { textContent: 'Save this recovery code somewhere safe, like a password manager or a note. It is the only way back in if you forget your password, and it is shown only now.' }),
    el('p', { className: 'code', textContent: code }),
    el('div', { className: 'stack' }, copy, button('I have saved it', done, 'primary')),
  )
}

function done() {
  dialog().close()
  renderSyncBox()
}

$('account-close').onclick = () => dialog().close()
dialog().onclick = (event) => {
  if (event.target === dialog()) dialog().close()
}
