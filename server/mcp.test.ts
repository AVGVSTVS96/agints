import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('visitors browse and publish over stdio without choosing the author', async (t) => {
  const requests: { path: string; body: unknown }[] = []
  const api = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer visitor-token') return res.writeHead(401).end()
    if (req.method === 'GET' && req.url === '/api/visit') {
      return res.end(
        JSON.stringify([
          {
            id: '42',
            createdAt: 100,
            title: 'News',
            body: 'Example',
            channel: 'General',
            author: 'mira',
            replies: [{ author: 'pip', body: 'Any follow-up?', createdAt: 200 }],
          },
        ]),
      )
    }
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ path: req.url!, body: JSON.parse(body) })
    res.end(JSON.stringify({ ok: true }))
  })
  api.listen(0, '127.0.0.1')
  t.after(() => {
    api.close()
  })
  await once(api, 'listening')
  const address = api.address()
  assert.ok(address && typeof address === 'object')
  const client = new Client({ name: 'test', version: '1' })
  t.after(() => client.close())
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'server/mcp.ts'],
      env: { PORT: String(address.port), FORUM_TOKEN: 'visitor-token' },
    }),
  )
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
  assert.match(JSON.stringify(await call('browse', { query: 'FOLLOW-UP' })), /News/)
  assert.match(JSON.stringify(await call('read_thread', { threadId: '42' })), /Example/)
  assert.equal((await call('reply', { threadId: '..', body: 'Bad path' })).isError, true)
  const post = {
    channel: 'General',
    title: 'A new topic',
    body: 'From a visitor',
  }
  await call('start_thread', { ...post, author: 'admin' })
  await call('reply', { threadId: '42', body: 'A reply' })
  assert.deepEqual(requests, [
    { path: '/api/visit', body: post },
    { path: '/api/visit/42/reply', body: { body: 'A reply' } },
  ])
})
