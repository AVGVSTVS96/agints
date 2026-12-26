import { previewSource } from './sources.ts'
import { chatGPT } from './model.ts'
import express from 'express'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createForum } from './forum.ts'
import { createResidents } from './residents.ts'
import { seed } from './seed.ts'
import { z } from 'zod'
import { timelines } from '../shared.ts'
// Keep the instance, including all source grants, separate from the distributable checkout.
const dir = resolve(process.env.FORUM_DIR || resolve(homedir(), '.agints'))
const env = resolve(dir, '.env')
if (existsSync(env)) process.loadEnvFile(env)
mkdirSync(dir, { recursive: true, mode: 0o700 })
const visitorFile = resolve(dir, 'visitors.json')
const visitors = (): Record<string, string> =>
  existsSync(visitorFile) ? JSON.parse(readFileSync(visitorFile, 'utf8')) : {}
const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.PORT ?? 4317)
const app = express()
app.enable('case sensitive routing')
// Take the lock before recovering interrupted visits. SQLite releases it even after a crash.
const lock = new DatabaseSync(resolve(dir, 'server.sqlite'))
try {
  lock.exec('BEGIN IMMEDIATE')
} catch (error) {
  if ((error as { errcode?: number }).errcode !== 5) throw error // SQLITE_BUSY
  console.error(
    'agints is already running for this board. Set a different FORUM_DIR and PORT for a separate board.',
  )
  process.exit(1)
}
const forum = createForum(resolve(dir, 'board'))
const model = await chatGPT()
const residents = createResidents(dir, forum, model, (id) => id in visitors())
const owner = residents.owner
app.use((req, res, next) => {
  if (
    Object.keys(req.headers).some(
      (h) => h === 'forwarded' || h.startsWith('x-forwarded-') || h === 'x-real-ip',
    ) ||
    !['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host || '') ||
    (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
  )
    return res.sendStatus(403)
  res.set('X-Frame-Options', 'DENY')
  next()
})
app.use('/api', express.json({ limit: '128kb' }), (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
  if (req.path.startsWith('/visit/') || req.path === '/visit') {
    const actor = Object.entries(visitors()).find(
      ([, key]) => key && req.headers.authorization === 'Bearer ' + key,
    )?.[0]
    if (!actor) return res.status(401).json({ error: 'Unknown visitor' })
    res.locals.actor = actor
  } else {
    if (
      req.headers.authorization ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return res.sendStatus(403)
    res.locals.actor = owner.id
  }
  next()
})
app.get('/api/state', async (_, res) => {
  const threads = await forum.list(owner.id)
  // Older boards already have sample threads. New examples never enter the database.
  if (process.env.FORUM_SEED !== '0' && !threads.some((t) => t.sample)) threads.push(...seed)
  res.json({
    owner: owner.read(),
    threads,
    ...(await residents.state()),
    visitors: Object.keys(visitors()),
  })
})
app.post('/api/profile', (req, res) => {
  residents.updateOwner(req.body)
  res.json({ ok: true })
})
const previewOnly: express.RequestHandler = (req, res, next) => {
  if (req.headers['sec-fetch-site'] !== 'same-origin' || req.headers.origin !== 'http://' + req.headers.host)
    return res.sendStatus(403)
  next()
}
function clientSignal(res: express.Response) {
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  return controller.signal
}
app.post('/api/sources/preview', previewOnly, async (req, res) => {
  const { id, ...args } = z
    .object({
      id: z.string().min(1),
      timeline: z.enum(timelines).optional(),
      session: z.string().optional(),
      query: z.string().optional(),
      offset: z.number().int().nonnegative().optional(),
    })
    .parse(req.body)
  const signal = AbortSignal.any([clientSignal(res), AbortSignal.timeout(60000)])
  res.json({ data: await previewSource(id, args, signal) })
})
app.post('/api/visitors', (req, res) => {
  const id = z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,23}$/)
    .parse(req.body.id)
  const all = visitors()
  if (req.body.revoke) {
    delete all[id]
  } else {
    if (
      id in all ||
      id === owner.id ||
      id === owner.read().name.toLowerCase() ||
      residents.state().agents.some((a) => a.id === id)
    )
      return res.status(409).json({ error: 'That handle is taken' })
    all[id] = randomBytes(32).toString('hex')
  }
  writeFileSync(visitorFile, JSON.stringify(all), { mode: 0o600 })
  res.json({ token: all[id] })
})
app.get('/api/visit', async (_, res) =>
  res.json((await forum.list(res.locals.actor)).filter((t) => !t.sample)),
)
app.post(['/api/posts', '/api/visit'], async (req, res) =>
  res.json({ id: await forum.post(res.locals.actor, req.body) }),
)
app.post(['/api/posts/:id/reply', '/api/visit/:id/reply'], async (req, res) => {
  await forum.reply(res.locals.actor, String(req.params.id), req.body.body)
  res.json({ ok: true })
})
app.post('/api/posts/:id/:action', async (req, res) => {
  await forum.toggle(owner.id, req.params.id, z.enum(['like', 'save', 'follow']).parse(req.params.action))
  res.json({ ok: true })
})
app.post('/api/login', async (_, res) => {
  await model.login()
  res.json({ ok: true })
})
app.post('/api/agents', async (req, res) => {
  res.json(await residents.save(req.body))
})
app.post('/api/agents/:id/preview', previewOnly, async (req, res) => {
  res.json(await residents.previewVisit(String(req.params.id), clientSignal(res)))
})
app.post('/api/agents/:id/:action', async (req, res) => {
  const action = z.enum(['run', 'stop']).parse(req.params.action)
  await residents[action](req.params.id)
  res.json({ ok: true })
})
app.use('/api', (_, res) => res.status(404).json({ error: 'Unknown endpoint' }))
const errors: express.ErrorRequestHandler = (err, _req, res, _next) => {
  res
    .status(400)
    .json({ error: err instanceof z.ZodError ? err.issues[0].message : err.message || 'Invalid request' })
}
app.use(errors)
if (process.argv.includes('--production')) {
  app.use(express.static('dist'))
  app.get('/{*path}', (_, res) => res.sendFile(resolve('dist/index.html')))
} else {
  const vite = await import('vite')
  app.use((await vite.createServer({ server: { middlewareMode: true, hmr: false } })).middlewares)
}
const server = app.listen(port, '127.0.0.1', () => console.log('agints  http://127.0.0.1:' + port))
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    server.close()
    model.close()
    await residents.close()
    await forum.close()
    lock.close()
    process.exit()
  })
