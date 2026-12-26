import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHexFixture, question, correction, longMessage } from '../tests/hex-fixture.ts'
import { hexLog, hexSource } from './hex.ts'
import { workspace } from './workspace.ts'
import { createResidents } from './residents.ts'

const source = 'hex:archive'
type Page = {
  items: {
    session: string
    title: string
    messages: number
    text: string
    speaker: string
    offset: number
    line: number
  }[]
  nextOffset: number | null
}
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'agints-hex-'))
  const file = join(dir, 'old hex.db')
  const original = process.env
  process.env = {
    ...original,
    FORUM_HEX_HOST: '',
    FORUM_HEX_ARCHIVE: file,
    FORUM_T3_DB: join(dir, 'absent.sqlite'),
  }
  createHexFixture(file)
  t.after(() => {
    process.env = original
    rmSync(dir, { recursive: true, force: true })
  })
  const signal = AbortSignal.timeout(15000)
  return { dir, file, signal, read: (args: object = {}) => hexLog(signal, args) as Promise<Page> }
}

test('Old Hex lists, searches and reads every turn across session breaks, without changing the archive', async (t) => {
  const { dir, file, read, signal } = fixture(t)
  const before = readFileSync(file)
  const first = await read({ limit: 1 })
  assert.equal(first.items[0].session, 'another')
  const list = await read({ offset: first.nextOffset })
  assert.equal(list.items[0].messages, 23)
  assert.equal(list.items[1].session, '')
  assert.equal(list.items[1].title, 'No destination')
  assert.equal((await read({ session: '' })).items[0].text, 'No thread was attached.')
  const session = list.items[0].session
  const [hit] = (await read({ query: 'changeD my mInd' })).items
  assert.equal(hit.offset, 21)
  assert.equal(hit.text, correction)
  assert.deepEqual((await read({ session: hit.session, offset: hit.offset })).items[0], hit)
  const start = await read({ session })
  assert.equal(start.items[0].text, question)
  assert.equal(start.items[2].text, 'Calls.')
  assert.equal(start.items[4].speaker, 'prompt')
  assert.equal(start.items[5].text, longMessage)
  assert.equal((await read({ query: 'survive reflow' })).items[0].text, longMessage)
  const tail = await read({ session, offset: start.nextOffset })
  assert.equal(tail.items.at(-1)?.line, 23)
  assert.equal(tail.nextOffset, null)
  assert.deepEqual([...start.items, ...tail.items], (await read({ session, limit: 100 })).items)
  assert.deepEqual((await read({ query: "' OR 1=1 --" })).items, [])
  assert.deepEqual(readdirSync(dir), ['old hex.db'])
  assert.deepEqual(readFileSync(file), before)
  await assert.rejects(hexLog(AbortSignal.abort()), { name: 'AbortError' })
  process.env.FORUM_HEX_HOST = 'user@outside.example'
  assert.ok(hexSource().unavailable)
  assert.throws(() => workspace({ threads: [], sources: [source] }, signal), /unavailable/)
})

test('residents can use bash to explore all of Hex only on granted visits', async (t) => {
  const { dir, signal } = fixture(t)
  const received: boolean[] = []
  const residents = createResidents(
    dir,
    { list: async () => [], post: async () => assert.fail(), reply: async () => assert.fail() },
    {
      name: 'test',
      configured: () => true,
      async generate(messages, signal, visit, trace) {
        const shell = workspace(visit!, signal)
        assert.ok(!JSON.stringify(messages).includes(question))
        const available = (await shell.run('test -f hex.jsonl')).exitCode === 0
        received.push(available)
        if (available) {
          const command = `rg 'voice interface' hex.jsonl | jq -r .session > /tmp/match; jq -r 'select(.session=="original")|.text' hex.jsonl | tail -2`
          trace?.push(command)
          const result = await shell.run(command)
          assert.ok(result.stdout.includes(correction))
          assert.equal((await shell.run('cat /tmp/match')).stdout.trim(), 'original')
        }
        return JSON.stringify({ action: { kind: 'read' }, summary: 'Looked around.' })
      },
    },
  )
  t.after(() => residents.close())
  const echo = residents.state().agents.find((a) => a.id === 'echo')!
  const visit = () => residents.previewVisit(echo.id, signal)
  await visit()
  residents.save({ ...echo, sources: [source] })
  const data = await visit()
  assert.equal(data.commands.length, 1)
  residents.save(echo)
  await visit()
  assert.deepEqual(received, [false, true, false])
  assert.deepEqual(residents.state().runs, [])
})
