// The nebodygym.in accounts and sync server. Plain Node: node:http and node:sqlite, no packages.
// Deploy to the phone with `dukoi deploy` from this folder. Dukoi sets PORT and DATA_DIR.
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { checkSecret, DUMMY_HASH, hashSecret, newRecoveryCode, newToken, normalizeCode, tokenHash } from './crypto.js'
import { clean, MAX_ITEMS, merge } from './sync.js'

const PORT = Number(process.env.PORT ?? 8787)
const HOST = process.env.HOST ?? '0.0.0.0'
const DATA_DIR = process.env.DATA_DIR ?? '.'
/** The sites allowed to call this server from a browser. */
const ORIGINS = new Set((process.env.ALLOWED_ORIGINS ?? 'https://nebodygym.in,http://localhost:5173').split(',').map((o) => o.trim()))
/** A session lasts this long after it was last used. */
const SESSION_DAYS = 180
const MAX_BODY = 1024 * 1024

mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(join(DATA_DIR, 'nebodygym.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    recovery TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS documents (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    items TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`)

// ---- Requests and answers ----

class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function send(response, status, body, origin) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' }
  if (origin && ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  response.writeHead(status, headers)
  response.end(body === undefined ? '' : JSON.stringify(body))
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Problem(413, 'That is too much data for one request.'))
        request.destroy()
      } else chunks.push(chunk)
    })
    request.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(new Problem(400, 'The request was not valid JSON.'))
      }
    })
    request.on('error', reject)
  })
}

/** Behind the Cloudflare tunnel every request comes from 127.0.0.1, and Cloudflare names the visitor in this header. */
const clientIp = (request) => String(request.headers['cf-connecting-ip'] ?? request.socket.remoteAddress ?? '')

// ---- Rate limits: in memory, per visitor and per username, so guessing passwords is slow ----

const attempts = new Map()
/** Allows `limit` tries per `minutes` for a key; throws once they are used up. */
function limit(key, max, minutes) {
  const now = Date.now()
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < minutes * 60_000)
  if (recent.length >= max) throw new Problem(429, `Too many tries. Wait ${minutes} minutes and try again.`)
  recent.push(now)
  attempts.set(key, recent)
}
// Old entries go, so the map cannot grow without end.
setInterval(() => {
  const now = Date.now()
  for (const [key, times] of attempts) if (times.every((t) => now - t > 60 * 60_000)) attempts.delete(key)
}, 10 * 60_000).unref()

// ---- Accounts ----

const USERNAME = /^[a-z0-9._-]{3,32}$/i

function checkUsername(username) {
  if (typeof username !== 'string' || !USERNAME.test(username)) {
    throw new Problem(400, 'Choose a username of 3 to 32 letters, numbers, dots, dashes or underscores.')
  }
  return username
}
function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new Problem(400, 'Use a password of at least 8 characters.')
  return password
}

function startSession(userId) {
  const token = newToken()
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash(token), userId, Date.now() + SESSION_DAYS * 864e5)
  return token
}

/** The signed-in user, from the `Authorization: Bearer` header. Each use extends the session. */
function signedIn(request) {
  const token = /^Bearer (\S+)$/.exec(String(request.headers.authorization ?? ''))?.[1]
  if (!token) throw new Problem(401, 'Sign in first.')
  const hash = tokenHash(token)
  const row = db.prepare('SELECT users.id, users.username, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = ?').get(hash)
  if (!row || row.expires_at < Date.now()) throw new Problem(401, 'Your session has ended. Sign in again.')
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(Date.now() + SESSION_DAYS * 864e5, hash)
  return { id: row.id, username: row.username, token: hash }
}

async function signup(body, ip) {
  limit(`signup:${ip}`, 5, 60)
  const username = checkUsername(body.username)
  const password = checkPassword(body.password)
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new Problem(409, 'That username is taken. Try another one.')
  const recovery = newRecoveryCode()
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, password, recovery, created_at) VALUES (?, ?, ?, ?)')
    .run(username, await hashSecret(password), await hashSecret(normalizeCode(recovery)), Date.now())
  return { token: startSession(Number(lastInsertRowid)), username, recovery }
}

async function login(body, ip) {
  const username = String(body.username ?? '')
  limit(`login-ip:${ip}`, 20, 15)
  limit(`login-user:${username.toLowerCase()}`, 10, 15)
  const user = db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username)
  // An unknown name costs the same time as a wrong password, so the answer does not tell which names exist.
  const ok = await checkSecret(String(body.password ?? ''), user?.password ?? DUMMY_HASH)
  if (!user || !ok) throw new Problem(401, 'That username and password do not match.')
  return { token: startSession(user.id), username: user.username }
}

/** A forgotten password: the recovery code sets a new one, signs out every device, and gives a new code. */
async function recover(body, ip) {
  const username = String(body.username ?? '')
  limit(`recover-ip:${ip}`, 10, 60)
  limit(`recover-user:${username.toLowerCase()}`, 5, 60)
  const password = checkPassword(body.password)
  const user = db.prepare('SELECT id, username, recovery FROM users WHERE username = ?').get(username)
  const ok = await checkSecret(normalizeCode(body.recovery), user?.recovery ?? DUMMY_HASH)
  if (!user || !ok) throw new Problem(401, 'That username and recovery code do not match.')
  const recovery = newRecoveryCode()
  db.prepare('UPDATE users SET password = ?, recovery = ? WHERE id = ?').run(await hashSecret(password), await hashSecret(normalizeCode(recovery)), user.id)
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
  return { token: startSession(user.id), username: user.username, recovery }
}

async function changePassword(user, body) {
  limit(`password:${user.id}`, 10, 15)
  const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id)
  if (!(await checkSecret(String(body.current ?? ''), row.password))) throw new Problem(401, 'Your current password is not right.')
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashSecret(checkPassword(body.password)), user.id)
  // Other devices sign in again with the new password; this one stays signed in.
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, user.token)
  return { ok: true }
}

async function deleteAccount(user, body) {
  limit(`delete:${user.id}`, 10, 15)
  const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id)
  if (!(await checkSecret(String(body.password ?? ''), row.password))) throw new Problem(401, 'Your password is not right.')
  // Sessions and the synced data go with the user (ON DELETE CASCADE).
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
  return { ok: true }
}

// ---- Sync ----

function readDocument(userId) {
  const row = db.prepare('SELECT items FROM documents WHERE user_id = ?').get(userId)
  return row ? JSON.parse(row.items) : {}
}

/** Merges what the device sends into what is stored, keeps it, and sends the merged document back. */
function sync(user, body) {
  limit(`sync:${user.id}`, 120, 15)
  const incoming = clean(body.items)
  db.exec('BEGIN IMMEDIATE')
  try {
    const merged = merge(readDocument(user.id), incoming)
    if (Object.keys(merged).length > MAX_ITEMS) throw new Problem(413, 'This account holds more data than the server keeps.')
    db.prepare('INSERT INTO documents (user_id, items, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET items = excluded.items, updated_at = excluded.updated_at').run(
      user.id,
      JSON.stringify(merged),
      Date.now(),
    )
    db.exec('COMMIT')
    return { items: merged }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// ---- Routes ----

const routes = {
  'GET /': () => ({ name: 'nebodygym.in accounts', ok: true }),
  'POST /auth/signup': (request, body) => signup(body, clientIp(request)),
  'POST /auth/login': (request, body) => login(body, clientIp(request)),
  'POST /auth/recover': (request, body) => recover(body, clientIp(request)),
  'POST /auth/logout': (request) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(signedIn(request).token)
    return { ok: true }
  },
  'GET /me': (request) => ({ username: signedIn(request).username }),
  'POST /account/password': (request, body) => changePassword(signedIn(request), body),
  'POST /account/delete': (request, body) => deleteAccount(signedIn(request), body),
  'GET /sync': (request) => ({ items: readDocument(signedIn(request).id) }),
  'POST /sync': (request, body) => sync(signedIn(request), body),
}

/** The path of a request, or a 400 for an address that cannot be read (like `//`), which would otherwise throw. */
function pathOf(request) {
  const url = request.url ?? '/'
  if (!URL.canParse(url, 'http://localhost')) throw new Problem(400, 'That request address is not valid.')
  return new URL(url, 'http://localhost').pathname
}

async function handle(request, response) {
  const origin = request.headers.origin
  try {
    // A browser asks first whether it may call; only the listed sites may.
    if (request.method === 'OPTIONS') {
      if (!origin || !ORIGINS.has(origin)) throw new Problem(403, 'This site may not call this server.')
      response.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      })
      return response.end()
    }
    const route = routes[`${request.method} ${pathOf(request)}`]
    if (origin && !ORIGINS.has(origin)) throw new Problem(403, 'This site may not call this server.')
    if (!route) throw new Problem(404, 'There is nothing here.')
    const body = request.method === 'POST' ? await readJson(request) : {}
    send(response, 200, await route(request, body), origin)
  } catch (error) {
    if (error instanceof Problem) return send(response, error.status, { error: error.message }, origin)
    console.error(error)
    send(response, 500, { error: 'Something went wrong on the server. Try again in a moment.' }, origin)
  }
}

// The last safety net: nothing a request does may stop the server. An error that escapes the handler
// (for example while sending the answer) is logged, and the request gets a 500 if it has no answer yet.
const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error(error)
    if (response.headersSent) return response.destroy()
    send(response, 500, { error: 'Something went wrong on the server. Try again in a moment.' })
  })
})

server.listen(PORT, HOST, () => console.log(`nebodygym accounts listening on ${HOST}:${PORT}, data in ${DATA_DIR}`))
