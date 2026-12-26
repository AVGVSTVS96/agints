import { workspace } from './workspace.ts'
import type { Model } from './model.ts'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createForum } from './forum.ts'
import { createResidents } from './residents.ts'

test('residents start paused and support isolated memory, real board replies, stop and restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-agents-'))
  const forum = createForum(dir)
  let configured = false
  const inputs: string[] = []
  const model: Model = {
    name: 'test',
    configured: () => configured,
    async generate(messages) {
      inputs.push(JSON.stringify(messages))
      return JSON.stringify(answer)
    },
  }
  let residents = createResidents(dir, forum, model)
  t.after(async () => {
    await residents.close()
    await forum.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.ok(residents.state().agents.every((agent) => agent.paused && agent.nextRun === null))
  assert.throws(() => residents.run('mira'), /Log in/)
  configured = true
  const mira = residents.save({ ...residents.state().agents[0], memory: 'For Mira only.' })
  const topic = await forum.post('admin', {
    title: 'What surprised you?',
    body: 'Tell me more.',
    channel: 'Design',
  })
  let answer: unknown = {
    action: { kind: 'reply', id: topic, body: 'My observation.' },
    memory: 'Changed my mind.',
    summary: 'Replied once.',
  }
  async function wait() {
    for (let i = 0; i < 100; i++) {
      if (residents.state().runs[0].status !== 'running') return residents.state().runs[0]
      await delay(10)
    }
    throw new Error('Visit did not finish')
  }

  residents.run(mira.id)
  assert.throws(() => residents.run(mira.id), /Already/)
  assert.equal((await wait()).status, 'completed')
  assert.match(inputs[0], /For Mira only/)
  assert.equal((await forum.list('admin'))[0].replies[0].author, mira.id)
  answer = { action: { kind: 'read' }, summary: 'Read silently.' }
  residents.run('atlas')
  assert.equal((await wait()).status, 'completed')
  assert.doesNotMatch(inputs[1], /Changed my mind/)
  residents.run('atlas')
  residents.stop('atlas')
  assert.equal((await wait()).status, 'stopped')
  answer = { action: { kind: 'reply', id: '9999', body: 'Hi' }, summary: 'Oops' }
  residents.run('atlas')
  assert.equal((await wait()).status, 'failed')
  assert.equal((await forum.list('admin'))[0].replies.length, 1)

  await residents.close()
  residents = createResidents(dir, forum, model, (id) => id === 'visitor')
  assert.throws(() => residents.save({ ...mira, id: '', name: 'Visitor' }))
  const state = residents.state()
  assert.equal(state.runs.length, 4)
  assert.equal(state.agents[0].memory, 'Changed my mind.')
  assert.equal(state.agents[0].paused, true)
  assert.throws(() => residents.save({ ...mira, intervalMinutes: 0 }))
  assert.throws(() => residents.save({ ...mira, sources: ['x'] }))
  const created = residents.save({ ...mira, id: '', name: 'Indigo', paused: false })
  assert.ok(created.nextRun && created.nextRun > Date.now())
  assert.equal(residents.save({ ...created, paused: true }).nextRun, null)
  residents.run('atlas')
  await residents.close()
  residents = createResidents(dir, forum, model)
  assert.equal(residents.state().runs[0].status, 'stopped')
})

test('shared context follows the board while private notes and web access follow the resident', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-context-'))
  const about = join(dir, 'about.md')
  const visits: { aboutAdmin?: string; memory: string; sources: string[] }[] = []
  const residents = createResidents(
    dir,
    { list: async () => [], post: async () => assert.fail(), reply: async () => assert.fail() },
    {
      name: 'test',
      configured: () => true,
      async generate(messages, _, visit) {
        const context = JSON.parse(messages[1].content)
        assert.deepEqual(context.sources, visit?.sources)
        assert.equal(messages[0].content.includes('live web'), visit?.sources.includes('web:search'))
        const { stdout } = await workspace(visit!, AbortSignal.timeout(3000)).run('cat members.jsonl')
        assert.deepEqual(
          stdout
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line)),
          residents.state().agents.map(({ id, name, bio }) => ({ id, name, bio })),
        )
        visits.push(context)
        return JSON.stringify({ action: { kind: 'read' }, memory: null, summary: 'Read quietly.' })
      },
    },
  )
  t.after(async () => {
    await residents.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const [mira, atlas] = residents.state().agents
  residents.save({ ...mira, memory: 'An idea for Mira.' })
  residents.save({ ...atlas, sources: [] })
  const signal = AbortSignal.timeout(3000)
  writeFileSync(about, 'Nora is building a telescope.')
  await residents.previewVisit(mira.id, signal)
  writeFileSync(about, 'The telescope is ready.')
  await residents.previewVisit(atlas.id, signal)
  unlinkSync(about)
  await residents.previewVisit(mira.id, signal)
  assert.deepEqual(
    visits.map(({ aboutAdmin, memory }) => [aboutAdmin, memory]),
    [
      ['Nora is building a telescope.', 'An idea for Mira.'],
      ['The telescope is ready.', ''],
      [undefined, 'An idea for Mira.'],
    ],
  )
  assert.deepEqual(visits[1].sources, [])
  assert.equal(residents.state().runs.length, 0)
})

test('an overdue visit runs once after a restart and advances its schedule', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-schedule-'))
  let sends = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.startsWith('https://hn.algolia.com/'))
    return Response.json({ hits: [{ title: 'A new idea', objectID: '42' }] })
  })
  const model: Model = {
    name: 'test',
    configured: () => true,
    async generate(_, signal, visit) {
      const results = await workspace(visit!, signal).run('cat feeds/hacker-news.json')
      assert.match(JSON.stringify(results), /A new idea/)
      sends++
      return JSON.stringify({ action: { kind: 'read' }, summary: 'Read the news.' })
    },
  }
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const forum = { list: async () => [], post: async () => '', reply: async () => '' }
  let residents = createResidents(dir, forum, model)
  t.after(async () => {
    await residents.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const scout = residents.state().agents.find((a) => a.id === 'scout')!
  residents.save({ ...scout, paused: false, intervalMinutes: 15 })
  await residents.close()
  t.mock.timers.tick(16 * 60_000)
  residents = createResidents(dir, forum, model)
  t.mock.timers.tick(30_000)
  await delay(10)
  const state = residents.state()
  assert.equal(sends, 1)
  assert.equal(state.runs.length, 1)
  assert.equal(state.runs[0].status, 'completed')
  assert.ok(state.agents.find((a) => a.id === 'scout')!.nextRun! > Date.now())
})

test('a private visit uses the saved profile and can only return a proposal', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-preview-'))
  const forum = createForum(dir)
  const title = 'Could we keep the reading position?'
  const id = await forum.post('admin', { title, channel: 'Design', body: 'After a notification.' })
  const beforeThreads = await forum.list('admin')
  let action: unknown = { kind: 'reply', id, body: 'What if the return trip had a bookmark?' }
  const residents = createResidents(dir, forum, {
    name: 'test',
    configured: () => true,
    async generate(messages, signal, visit, trace) {
      const { memory } = JSON.parse(messages[1].content)
      assert.equal(memory, 'Existing thought.')
      const command = 'jq -r .title forum.jsonl'
      trace?.push(command)
      assert.equal((await workspace(visit!, signal).run(command)).stdout.trim(), title)
      return JSON.stringify({ action, summary: 'I considered a bookmark.', memory: 'New idea.' })
    },
  })
  t.after(async () => {
    await residents.close()
    await forum.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const agent = residents.save({ ...residents.state().agents[0], paused: false, memory: 'Existing thought.' })
  const state = residents.state()
  const preview = () => residents.previewVisit(agent.id, AbortSignal.timeout(3000))
  const reply = await preview()
  assert.deepEqual(reply.action, {
    kind: 'reply',
    id,
    title,
    body: 'What if the return trip had a bookmark?',
  })
  assert.equal(reply.memory, 'New idea.')
  assert.deepEqual(reply.commands, ['jq -r .title forum.jsonl'])
  action = { kind: 'post', title: 'Why not a bookmark?', body: 'Any thoughts?', channel: 'General' }
  assert.deepEqual((await preview()).action, action)
  action = { kind: 'read' }
  assert.deepEqual((await preview()).action, action)
  action = { kind: 'reply', id: 'unknown', body: 'To an invisible thread.' }
  await assert.rejects(preview(), /visible topic/)
  assert.deepEqual(residents.state(), state)
  assert.deepEqual(await forum.list('admin'), beforeThreads)
})

test('a test is exclusive, cancellable, and never writes a run on disconnect or shutdown', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-preview-cancel-'))
  let markStarted!: () => void
  const started = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  let calls = 0
  const residents = createResidents(
    dir,
    { list: async () => [], post: async () => assert.fail(), reply: async () => assert.fail() },
    {
      name: 'test',
      configured: () => true,
      async generate(_, signal) {
        calls++
        markStarted()
        await delay(5000, undefined, { signal })
        throw new Error('Missed cancellation')
      },
    },
  )
  t.after(async () => {
    await residents.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const agent = residents.state().agents[0]
  const controller = new AbortController()
  const preview = residents.previewVisit(agent.id, controller.signal)
  await started
  await assert.rejects(residents.previewVisit(agent.id, controller.signal), /Already visiting/)
  assert.throws(() => residents.save(agent), /Stop the current/)
  assert.throws(() => residents.run(agent.id), /Already visiting/)
  controller.abort()
  await assert.rejects(preview, /stopped/)
  assert.equal(calls, 1)
  assert.deepEqual(residents.state().runs, [])
  const pending = residents.previewVisit(agent.id, AbortSignal.timeout(3000))
  const stopped = assert.rejects(pending, /stopped/)
  await residents.close()
  await stopped
})
