import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { githubSources, github } from './github.ts'

test('GitHub returns whole responses and enforces the selected project on every request', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-gh-'))
  const original = process.env
  process.env = { ...original, PATH: dir + delimiter + original.PATH, FORUM_GITHUB_REPOS: 'owner/work' }
  t.after(() => {
    process.env = original
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho credential-for-test\n', { mode: 0o700 })
  const signal = new AbortController().signal
  const source = 'github:owner/work'
  const across = 'github:activity'
  const read = (path?: string, raw = false) => github([source], signal, path, raw)
  assert.deepEqual(
    githubSources().map((s) => s.id),
    [across, source],
  )
  const requests: string[] = []
  const data = { body: 'full text'.repeat(2000), details: { custom: true } }
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'manual')
    const headers = new Headers(options.headers)
    assert.equal(headers.get('Authorization'), 'Bearer credential-for-test')
    requests.push(url)
    if (url.endsWith('/user')) return Response.json({ login: 'Owner' })
    if (url.endsWith('/issues/42')) return Response.redirect('https://example.org/elsewhere', 301)
    if (headers.get('accept')?.includes('raw')) return new Response(data.body)
    return Response.json(data)
  })
  await assert.rejects(github([source], AbortSignal.abort()), { name: 'AbortError' })
  for (const path of [
    '/user/repos',
    '/repos/owner/other',
    '/repos/owner/work/contents/../../else',
    '/repos/owner/work/%2e%2e/other',
    '/repos/owner/work//actions/variables',
    'https://example.org',
  ])
    await assert.rejects(read(path))
  assert.equal(requests.length, 0)
  assert.deepEqual(await read(), data)
  assert.equal(requests.at(-1), 'https://api.github.com/repos/owner/work')
  assert.deepEqual(await read('/repos/owner/work/issues/14/comments?page=2'), data)
  assert.equal(requests.at(-1), 'https://api.github.com/repos/owner/work/issues/14/comments?page=2')
  assert.equal(await read('/repos/owner/work/contents/hello.ts', true), data.body)
  await assert.rejects(read('/repos/owner/work/issues/42'), /301/)
  delete process.env.FORUM_GITHUB_REPOS
  const all = (path?: string) => github([across], signal, path)
  await all()
  assert.equal(requests.at(-1), 'https://api.github.com/user/repos?sort=pushed&per_page=10&type=owner')
  await assert.rejects(all('/user/repos?type=all'))
  await assert.rejects(all('/repos/unrelated/other'), /not owned/)
  assert.equal(requests.at(-1), 'https://api.github.com/user')
  await all('/repos/owner/another/pulls')
  assert.equal(requests.at(-1), 'https://api.github.com/repos/owner/another/pulls')
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "private error" >&2\nexit 1')
  await assert.rejects(all(), /^Error: Sign in to GitHub with gh on the server\.$/)
})
