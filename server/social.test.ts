import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { timeline, socialSources } from './social.ts'

test('X reads require a configured host, granted source, and confirmed reader identity', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-x-'))
  const old = process.env
  process.env = {
    ...old,
    PATH: dir + ':' + old.PATH,
    FORUM_X_HOST: '',
    FORUM_X_READER: '',
    FORUM_X_PROFILES: '',
  }
  t.after(() => {
    process.env = old
    rmSync(dir, { recursive: true, force: true })
  })
  const signal = new AbortController().signal
  const read = (...args: string[]) => timeline(['x:primary'], signal, args)
  const ssh = (source: string) => writeFileSync(join(dir, 'ssh'), '#!/bin/sh\n' + source, { mode: 0o700 })
  assert.deepEqual(socialSources(), [])
  process.env.FORUM_X_PROFILES = 'primary=author;bad'
  assert.throws(socialSources, /id=handle/)
  process.env.FORUM_X_PROFILES = 'primary=author,primary=other'
  assert.throws(socialSources, /unique/)
  process.env.FORUM_X_PROFILES = 'primary=@Author, team=teamAccount'
  assert.deepEqual(
    socialSources().map((s) => [s.id, s.label]),
    [
      ['x:primary', '@Author'],
      ['x:team', '@teamAccount'],
    ],
  )
  assert.ok(socialSources().every((s) => s.unavailable))
  process.env.FORUM_X_READER = '@ReadOnly'
  await assert.rejects(read(), /unavailable/)
  process.env.FORUM_X_HOST = '-oProxyCommand=x'
  await assert.rejects(read(), /unavailable/)
  process.env.FORUM_X_HOST = 'server'
  process.env.FORUM_X_READER = 'invalid$'
  await assert.rejects(read(), /unavailable/)
  process.env.FORUM_X_READER = '@ReadOnly'
  assert.ok(socialSources().every((s) => !s.unavailable))
  await assert.rejects(read('user', 'teamAccount'))
  await assert.rejects(read('--pages', '1; exit 1'))
  await assert.rejects(read('--pages', '-1'))
  await assert.rejects(read('post', 'message'))
  await assert.rejects(read('--replies', '--reposts'), /Choose/)
  ssh('exit 41')
  await assert.rejects(read(), /confirm/)
  ssh('echo private-error >&2; exit 1')
  await assert.rejects(read(), (error) => error instanceof Error && !error.message.includes('private-error'))
  const p = {
    id: '1',
    handle: 'Author',
    text: 'item'.repeat(200),
    created_at: '2026-12-10T20:00:00.000Z',
    links: ['https://example.org'],
  }
  const rows = [
    p,
    { ...p, id: '2', handle: 'other', reposted_by: 'Author' },
    { ...p, id: '3', reply_to: '4' },
    { ...p, id: '4', handle: 'teamAccount' },
    ...Array.from({ length: 7 }, (_, i) => ({
      ...p,
      id: String(10 + i),
      created_at: '2026-12-1' + (i + 1) + 'T20:00:00.000Z',
    })),
  ]
  ssh(`case "$*" in *'xfeed whoami'*'@readonly'*'xfeed user Author --json'*) ;; *) exit 1;; esac
 case "$*" in *'teamAccount'*) exit 1;; esac
 cat <<'END'
${rows.map((r) => JSON.stringify(r)).join('\n')}
END`)
  assert.deepEqual(
    (await read())
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row)),
    rows,
  )
  ssh(
    `case "$*" in *'xfeed whoami'*'xfeed user teamAccount --replies --pages 4 --json'*) ;; *) exit 1;; esac`,
  )
  assert.equal(
    await timeline(['x:primary', 'x:team'], signal, ['user', 'teamAccount', '--replies', '--pages', '4']),
    '',
  )
  const reposts = [rows[0], rows[1], { ...rows[1], id: 'another', reposted_by: 'SomeoneElse' }]
  ssh(`case "$*" in *"xfeed search 'from:Author filter:nativeretweets' --pages 3 --json"*) ;; *) exit 1;; esac
cat <<'END'
${reposts.map((row) => JSON.stringify(row)).join('\n')}
END`)
  assert.equal(await read('user', '@author', '--reposts', '--pages', '3'), JSON.stringify(rows[1]) + '\n')
})
