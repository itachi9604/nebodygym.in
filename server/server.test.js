// Starts the real server on a temporary database and talks to it over HTTP.
import { spawn } from 'node:child_process'
import { request as httpRequest } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { clean, merge } from './sync.js'

const PORT = 18787 + Math.floor(Math.random() * 1000)
const BASE = `http://127.0.0.1:${PORT}`
const ORIGIN = 'https://nebodygym.in'
let child
let dir

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'nebodygym-api-'))
  child = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((resolve) => child.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve()))
})
after(() => {
  child?.kill()
  rmSync(dir, { recursive: true, force: true })
})

/** A request from the site, with an optional session and a pretend visitor address for the rate limits. */
async function call(method, path, { body, token, ip = '10.0.0.1', origin = ORIGIN } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }
  if (origin) headers.Origin = origin
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers }
}

describe('accounts', () => {
  test('sign up gives a session and a recovery code; the name is taken after that, in any case', async () => {
    const up = await call('POST', '/auth/signup', { body: { username: 'Asha', password: 'correct horse' } })
    assert.equal(up.status, 200)
    assert.equal(up.body.username, 'Asha')
    assert.match(up.body.recovery, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    assert.ok(up.body.token.length > 40)
    const me = await call('GET', '/me', { token: up.body.token })
    assert.deepEqual(me.body, { username: 'Asha' })
    const again = await call('POST', '/auth/signup', { body: { username: 'asha', password: 'another one' }, ip: '10.0.0.2' })
    assert.equal(again.status, 409)
  })

  test('bad usernames and short passwords are refused', async () => {
    assert.equal((await call('POST', '/auth/signup', { body: { username: 'a', password: 'longenough' }, ip: '10.0.0.3' })).status, 400)
    assert.equal((await call('POST', '/auth/signup', { body: { username: 'bad name!', password: 'longenough' }, ip: '10.0.0.3' })).status, 400)
    assert.equal((await call('POST', '/auth/signup', { body: { username: 'shortpw', password: 'short' }, ip: '10.0.0.3' })).status, 400)
  })

  test('login works with the right password only, and the same message for an unknown name', async () => {
    await call('POST', '/auth/signup', { body: { username: 'ravi', password: 'pass word 1' }, ip: '10.0.0.4' })
    const ok = await call('POST', '/auth/login', { body: { username: 'RAVI', password: 'pass word 1' }, ip: '10.0.0.4' })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.username, 'ravi')
    const wrong = await call('POST', '/auth/login', { body: { username: 'ravi', password: 'nope nope' }, ip: '10.0.0.4' })
    const unknown = await call('POST', '/auth/login', { body: { username: 'nobody', password: 'nope nope' }, ip: '10.0.0.4' })
    assert.equal(wrong.status, 401)
    assert.equal(unknown.status, 401)
    assert.equal(wrong.body.error, unknown.body.error)
  })

  test('guessing passwords is stopped after 10 tries for one name', async () => {
    await call('POST', '/auth/signup', { body: { username: 'target', password: 'real password' }, ip: '10.0.1.1' })
    const statuses = []
    for (let i = 0; i < 11; i++) statuses.push((await call('POST', '/auth/login', { body: { username: 'target', password: `guess ${i}` }, ip: `10.0.2.${i}` })).status)
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401))
    assert.equal(statuses[10], 429)
  })

  test('a session token is refused after logout', async () => {
    const { body } = await call('POST', '/auth/signup', { body: { username: 'leaver', password: 'leaving now' }, ip: '10.0.0.5' })
    assert.equal((await call('POST', '/auth/logout', { token: body.token })).status, 200)
    assert.equal((await call('GET', '/me', { token: body.token })).status, 401)
    assert.equal((await call('GET', '/me', { token: 'made-up-token' })).status, 401)
  })

  test('the recovery code sets a new password, signs out other devices, and is replaced', async () => {
    const up = await call('POST', '/auth/signup', { body: { username: 'forgetful', password: 'old password' }, ip: '10.0.0.6' })
    const other = await call('POST', '/auth/login', { body: { username: 'forgetful', password: 'old password' }, ip: '10.0.0.6' })
    const code = up.body.recovery.toLowerCase().replaceAll('-', ' ')
    const rec = await call('POST', '/auth/recover', { body: { username: 'forgetful', recovery: code, password: 'new password' }, ip: '10.0.0.6' })
    assert.equal(rec.status, 200)
    assert.notEqual(rec.body.recovery, up.body.recovery)
    assert.equal((await call('GET', '/me', { token: other.body.token })).status, 401)
    assert.equal((await call('POST', '/auth/login', { body: { username: 'forgetful', password: 'new password' }, ip: '10.0.0.6' })).status, 200)
    // The old code is used up.
    const reuse = await call('POST', '/auth/recover', { body: { username: 'forgetful', recovery: up.body.recovery, password: 'third password' }, ip: '10.0.0.6' })
    assert.equal(reuse.status, 401)
  })

  test('changing the password keeps this device and signs out the others', async () => {
    const a = await call('POST', '/auth/signup', { body: { username: 'changer', password: 'first password' }, ip: '10.0.0.7' })
    const b = await call('POST', '/auth/login', { body: { username: 'changer', password: 'first password' }, ip: '10.0.0.7' })
    assert.equal((await call('POST', '/account/password', { token: a.body.token, body: { current: 'wrong', password: 'second password' } })).status, 401)
    assert.equal((await call('POST', '/account/password', { token: a.body.token, body: { current: 'first password', password: 'second password' } })).status, 200)
    assert.equal((await call('GET', '/me', { token: a.body.token })).status, 200)
    assert.equal((await call('GET', '/me', { token: b.body.token })).status, 401)
  })

  test('deleting the account needs the password and removes the data', async () => {
    const up = await call('POST', '/auth/signup', { body: { username: 'goodbye', password: 'final password' }, ip: '10.0.0.8' })
    await call('POST', '/sync', { token: up.body.token, body: { items: { 'b:2026-12-01': { t: 1, v: 70 } } } })
    assert.equal((await call('POST', '/account/delete', { token: up.body.token, body: { password: 'nope' } })).status, 401)
    assert.equal((await call('POST', '/account/delete', { token: up.body.token, body: { password: 'final password' } })).status, 200)
    assert.equal((await call('GET', '/me', { token: up.body.token })).status, 401)
    assert.equal((await call('POST', '/auth/login', { body: { username: 'goodbye', password: 'final password' }, ip: '10.0.0.8' })).status, 401)
    // The name is free again.
    assert.equal((await call('POST', '/auth/signup', { body: { username: 'goodbye', password: 'new person' }, ip: '10.0.0.9' })).status, 200)
  })
})

describe('sync', () => {
  test('two devices end up with the same data; the newer edit and the deletion win', async () => {
    const up = await call('POST', '/auth/signup', { body: { username: 'twodevices', password: 'two devices' }, ip: '10.0.3.1' })
    const phone = up.body.token
    const laptop = (await call('POST', '/auth/login', { body: { username: 'twodevices', password: 'two devices' }, ip: '10.0.3.1' })).body.token
    // The phone logs a workout and a weigh-in.
    await call('POST', '/sync', { token: phone, body: { items: { 'log:2026-12-28': { t: 100, v: ['push-up'] }, 'b:2026-12-28': { t: 100, v: 74 } } } })
    // The laptop, offline, logged another day, and later changed the weigh-in and removed the workout.
    const result = await call('POST', '/sync', {
      token: laptop,
      body: { items: { 'log:2026-12-29': { t: 150, v: ['crunches'] }, 'b:2026-12-28': { t: 200, v: 73.5 }, 'log:2026-12-28': { t: 200, v: null } } },
    })
    assert.deepEqual(result.body.items, {
      'log:2026-12-28': { t: 200, v: null },
      'log:2026-12-29': { t: 150, v: ['crunches'] },
      'b:2026-12-28': { t: 200, v: 73.5 },
    })
    // An older copy from the phone does not bring the workout back.
    const phoneAgain = await call('POST', '/sync', { token: phone, body: { items: { 'log:2026-12-28': { t: 100, v: ['push-up'] } } } })
    assert.equal(phoneAgain.body.items['log:2026-12-28'].v, null)
    assert.deepEqual((await call('GET', '/sync', { token: phone })).body.items, phoneAgain.body.items)
  })

  test('one account cannot see another', async () => {
    const a = (await call('POST', '/auth/signup', { body: { username: 'private-a', password: 'private a' }, ip: '10.0.4.1' })).body.token
    const b = (await call('POST', '/auth/signup', { body: { username: 'private-b', password: 'private b' }, ip: '10.0.4.2' })).body.token
    await call('POST', '/sync', { token: a, body: { items: { 'b:2026-12-01': { t: 5, v: 61 } } } })
    assert.deepEqual((await call('GET', '/sync', { token: b })).body.items, {})
    assert.equal((await call('GET', '/sync')).status, 401)
  })

  test('items that do not look right are dropped, and future times are brought back to now', () => {
    const now = 1000
    assert.deepEqual(
      clean({ 'b:2026-12-01': { t: 5, v: 70 }, 'b:bad': { t: 5, v: 70 }, 'b:2026-12-02': { t: 5, v: 2000 }, 'x:1': { t: 5, v: 1 }, 'fav:push-up': { t: 9999, v: true }, 'log:2026-12-01': { t: 5, v: ['<script>'] } }, now),
      { 'b:2026-12-01': { t: 5, v: 70 }, 'fav:push-up': { t: 1000, v: true } },
    )
    assert.deepEqual(merge({ k: { t: 2, v: 1 } }, { k: { t: 2, v: 2 } }), { k: { t: 2, v: 2 } })
  })

  test('own week plans are kept when they look right', () => {
    const good = { name: 'Leg day', days: { mon: ['barbell-squat', 'lunge'], thu: ['push-up'] } }
    assert.deepEqual(
      clean(
        {
          'plan:my-abc1': { t: 5, v: good },
          'plan:my-gone': { t: 5, v: null },
          'plan:bad': { t: 5, v: good },
          'plan:my-a2': { t: 5, v: { name: '', days: {} } },
          'plan:my-a3': { t: 5, v: { name: 'x', days: { someday: ['push-up'] } } },
          'plan:my-a4': { t: 5, v: { name: 'x', days: { mon: ['<b>'] } } },
          'plan:my-a5': { t: 5, v: { name: 'x', days: {}, extra: 1 } },
          'plan:my-a6': { t: 5, v: { name: 'x'.repeat(41), days: {} } },
        },
        10,
      ),
      { 'plan:my-abc1': { t: 5, v: good }, 'plan:my-gone': { t: 5, v: null } },
    )
  })
})

describe('the server only answers nebodygym.in', () => {
  test('other sites are refused, and the allowed site gets the right headers', async () => {
    const other = await call('GET', '/', { origin: 'https://evil.example' })
    assert.equal(other.status, 403)
    const ok = await call('GET', '/')
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN)
    const preflight = await fetch(`${BASE}/sync`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } })
    assert.equal(preflight.status, 403)
  })

  test('an address that cannot be read gets a 400, and the server keeps running', async () => {
    // fetch would tidy these up first, so they go out as they are.
    const raw = (path) =>
      new Promise((resolve, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port: PORT, path, headers: { Origin: ORIGIN } }, (res) => {
          res.resume()
          resolve(res.statusCode)
        })
        req.on('error', reject)
        req.end()
      })
    for (const path of ['//', '\\\\', 'http://[']) assert.equal(await raw(path), 400, `for ${path}`)
    assert.equal((await call('GET', '/')).status, 200)
  })

  test('a body over 1 MB is refused', async () => {
    const big = await call('POST', '/auth/login', { body: { username: 'x', password: 'y'.repeat(1_100_000) }, ip: '10.0.5.1' }).catch(() => ({ status: 413 }))
    assert.equal(big.status, 413)
  })
})
