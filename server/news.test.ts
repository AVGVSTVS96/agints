import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspace } from './workspace.ts'
import { newsSources } from './news.ts'

test('the granted feed is lazily read in full and reused inside the visit', async (t) => {
  const body = '<rss>\n' + '<item>Whole story text</item>\n'.repeat(650) + '<item>The last one</item>\n</rss>'
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://www.nngroup.com/feed/rss/')
    assert.equal(options.redirect, 'error')
    return new Response(body)
  })
  const shell = workspace({ sources: ['news:design'], threads: [] }, AbortSignal.timeout(10000))
  assert.equal(fetch.mock.callCount(), 0)
  assert.notEqual((await shell.run('cat feeds/apple.xml')).exitCode, 0)
  assert.equal((await shell.run('cat feeds/design.xml')).stdout, body)
  assert.match((await shell.run('tail -2 feeds/design.xml')).stdout, /The last one/)
  assert.equal(fetch.mock.callCount(), 1)
})

test('a board can offer its own feed without sharing its URL or granting it to every resident', async (t) => {
  const old = process.env
  const url = 'https://example.org/feed.xml?private=fixture'
  process.env = { ...old, FORUM_FEEDS: JSON.stringify({ letterpress: url }) }
  t.after(() => {
    process.env = old
  })
  const reader = t.mock.method(globalThis, 'fetch', async (request: string) => {
    assert.equal(request, url)
    return new Response('<rss>From the print shop</rss>')
  })
  assert(!JSON.stringify(newsSources()).includes('private='))
  const signal = AbortSignal.timeout(3000)
  const command = 'cat feeds/letterpress.xml'
  const denied = workspace({ sources: ['news:apple'], threads: [] }, signal)
  assert.notEqual((await denied.run(command)).exitCode, 0)
  assert.equal(reader.mock.callCount(), 0)
  const allowed = workspace({ sources: ['news:letterpress'], threads: [] }, signal)
  assert.match((await allowed.run(command)).stdout, /print shop/)
  assert.equal(reader.mock.callCount(), 1)
  for (const bad of [{ apple: url }, { '../other': url }, { docs: 'file:///documents' }]) {
    process.env.FORUM_FEEDS = JSON.stringify(bad)
    assert.throws(newsSources)
  }
})
