import { z } from 'zod'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { conversationSources, t3Log } from './conversations.ts'
import type { HistoryQuery } from './hex.ts'

test('T3 search and chronological reads preserve messages and enforce grants on every call', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-t3-'))
  const file = join(dir, 'statev2.sqlite')
  const old = process.env
  process.env = { ...old, FORUM_T3_DB: '' }
  assert.deepEqual(conversationSources(), [])
  assert.throws(() => t3Log(['t3:recent']), /FORUM_T3_DB/)
  process.env = { ...old, FORUM_T3_DB: file, FORUM_PROJECTS: join(dir, 'repo') }
  t.after(() => {
    process.env = old
    rmSync(dir, { recursive: true, force: true })
  })
  const source = 't3:repo'
  const all = 't3:recent'
  const read = (options: HistoryQuery) => t3Log([source], options)
  const response = z.object({
    items: z.array(z.record(z.string(), z.unknown())),
    nextOffset: z.number().nullable(),
  })
  assert.deepEqual(conversationSources(), [])
  assert.throws(() => read({}))
  assert.equal(existsSync(file), false)
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE projection_projects (project_id,title,workspace_root,deleted_at,archived_at);
    CREATE TABLE orchestration_v2_projection_threads (thread_id,project_id,title,updated_at,archived_at,deleted_at);
    CREATE TABLE orchestration_v2_projection_messages (thread_id,message_id,created_at,role,payload_json);
  `)
  const date = '2023-01-01T01:02:03.000Z'
  function thread(id: string, project: string, deleted = false) {
    db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES(?,?,?,?,?,?)').run(
      id,
      project,
      'Thread ' + id,
      date,
      date,
      deleted ? date : null,
    )
  }
  function message(id: string, index: number, text: string, speaker = 'user') {
    db.prepare('INSERT INTO orchestration_v2_projection_messages VALUES(?,?,?,?,?)').run(
      id,
      String(index).padStart(3, '0'),
      date,
      speaker,
      JSON.stringify({ createdBy: speaker === 'assistant' ? 'agent' : 'user', text }),
    )
  }
  for (const [id, root] of [
    ['repo', join(dir, 'repo')],
    ['other', join(dir, 'other', 'repo')],
    ['home', homedir()],
    ['scratch', join(dir, 'scratch', 'chat')],
    ['gone', join(dir, 'gone')],
  ]) {
    db.prepare('INSERT INTO projection_projects VALUES(?,?,?,?,?)').run(
      id,
      id,
      root,
      id === 'gone' ? date : null,
      date,
    )
    thread(id, id)
    message(id, 0, 'A request for ' + id)
  }
  thread('deleted', 'repo', true)
  message('deleted', 0, 'Removed from history.')
  const longText =
    'A reply about API keys in 2025\n' + 'https://example.com/docs '.repeat(160) + 'literal %_ end'
  for (let i = 1; i <= 52; i++) {
    thread('older-' + i, 'repo')
    message('repo', i, i === 30 ? longText : 'yes', i % 2 === 0 ? 'assistant' : 'user')
  }
  db.close()
  const before = readFileSync(file)
  assert.deepEqual(
    conversationSources().map((s) => s.id),
    [all, source],
  )
  const log = String(t3Log([source]))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(log.length, 53)
  assert.equal(log[30].text, longText)
  assert.ok(log.every((row) => row.session === 'repo'))
  for (const session of ['other', 'home', 'scratch', 'gone', 'deleted', "' OR 1=1 --"]) {
    assert.deepEqual(response.parse(read({ session })).items, [])
  }
  const visible = response.parse(t3Log([all], { query: 'request' }))
  assert.deepEqual(visible.items.map((i) => i.project).sort(), ['home', 'other', 'repo', 'scratch'])
  const readAll = async (args: object) => {
    let offset: number | null = 0
    const items = []
    do {
      const page = response.parse(read({ ...args, offset }))
      items.push(...page.items)
      offset = page.nextOffset
    } while (offset !== null)
    return items
  }
  const listed = await readAll({})
  assert.equal(listed.length, 53)
  assert.equal(listed.find((t) => t.session === 'repo')?.messages, 53)
  const matches = await readAll({ query: 'YES' })
  assert.equal(matches.length, 51)
  const found = await readAll({ query: 'literal %_' })
  assert.equal(found.length, 1)
  assert.equal(found[0].speaker, 'assistant')
  assert.equal(found[0].line, 31)
  assert.equal(found[0].offset, 30)
  assert.equal(found[0].at, date)
  const hit = response.parse(
    read({ session: String(found[0].session), offset: Number(found[0].offset), limit: 1 }),
  )
  assert.deepEqual(hit.items, found)
  assert.equal(hit.nextOffset, 31)
  assert.equal(found[0].text, longText)
  const messages = await readAll({ session: 'repo', query: 'ignored' })
  assert.equal(messages.length, 53)
  assert.deepEqual(messages[30], found[0])
  assert.equal(messages[0].text, 'A request for repo')
  process.env.FORUM_PROJECTS = ''
  assert.throws(() => read({ session: 'repo' }), /unavailable/)
  assert.deepEqual(readFileSync(file), before)
})
