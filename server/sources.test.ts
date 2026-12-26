import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHexFixture } from '../tests/hex-fixture.ts'

test('each visit gets one bash tool and an isolated scratch filesystem over real MCP', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-bash-'))
  const file = join(dir, 'fixture.db')
  const trace = join(dir, 'commands.jsonl')
  createHexFixture(file)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  async function start(sources: string[]) {
    const config = join(dir, sources.length + '.json')
    writeFileSync(
      config,
      JSON.stringify({
        visit: { sources, threads: [] },
        env: { FORUM_HEX_HOST: '', FORUM_HEX_ARCHIVE: file, FORUM_T3_DB: join(dir, 'missing') },
        trace,
      }),
    )
    const client = new Client({ name: 'test', version: '1' })
    t.after(() => client.close())
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'server/bash.ts', config],
      }),
    )
    assert.deepEqual(
      (await client.listTools()).tools.map((t) => t.name),
      ['bash'],
    )
    return async (command: string) => {
      const result = await client.callTool({ name: 'bash', arguments: { command } })
      const content = result.content as { text: string }[]
      return content[0]?.text
    }
  }
  const granted = await start(['hex:archive'])
  const other = await start([])
  assert.equal((await granted('wc -l < hex.jsonl')).trim(), '25')
  assert.equal(
    (await granted(`jq -r 'select(.session == "") | .text' hex.jsonl`)).trim(),
    'No thread was attached.',
  )
  await granted("rg 'changed my mind' hex.jsonl | jq -r .session > /tmp/match")
  assert.equal((await granted('cat /tmp/match')).trim(), 'original')
  assert.equal(
    (await other('test ! -f hex.jsonl && test ! -f /tmp/match && echo isolated')).trim(),
    'isolated',
  )
  assert.match(readFileSync(trace, 'utf8'), /rg .*changed my mind/)
})
