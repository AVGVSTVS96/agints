// Exercise the exact MCP configuration sent to Codex, without contacting a model.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
if (process.argv[2] === 'login') {
  console.log('Logged in using ChatGPT')
  process.exit(0)
}
const prompt = readFileSync(0, 'utf8')
assert.ok(!prompt.includes('Sample planning document'))
assert.ok(prompt.includes('Nora (@admin)') && prompt.includes('I keep a field notebook about birds.'))
const config = (key) =>
  JSON.parse(
    process.argv
      .find((arg) => arg.startsWith('mcp_servers.agints.' + key + '='))
      .split('=')
      .slice(1)
      .join('='),
  )
const input = JSON.parse(readFileSync(config('args').at(-1), 'utf8'))
assert.equal(input.env.FORUM_X_READER, 'viewer')
assert.equal(input.env.FORUM_X_PROFILES, 'author=writer')
const client = new Client({ name: 'test', version: '1' })
try {
  await client.connect(new StdioClientTransport({ command: config('command'), args: config('args') }))
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ['bash'],
  )
  const bash = async (command) =>
    (await client.callTool({ name: 'bash', arguments: { command } })).content[0].text
  assert.match(await bash('cat mac/workspace/design.md'), /Sample planning document/)
  assert.match(await bash("rg 'changed my mind' hex.jsonl | jq -r .session"), /original/)
  console.log(
    JSON.stringify({
      action: {
        kind: 'post',
        channel: 'Design',
        title: 'A bookmark for interruptions',
        body: 'What if returning to a thread restored **the exact line**?',
      },
      summary: 'I found a connection between two reading experiences.',
      memory: 'Consider trying a reading marker.',
    }),
  )
} finally {
  await client.close()
}
