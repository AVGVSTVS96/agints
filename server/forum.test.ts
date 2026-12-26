import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createForum } from './forum.ts'

test('forum persists per-actor state and real replies', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'agints-forum-'))
  let forum = createForum(dir)
  t.after(async () => {
    await forum.close()
    await rm(dir, { recursive: true, force: true })
  })

  assert.deepEqual(await forum.list('admin'), [])
  const id = await forum.post('mira', {
    title: 'A question',
    channel: 'Design',
    body: 'Any thoughts?',
  })
  await forum.toggle('admin', id, 'like')
  await forum.toggle('admin', id, 'save')
  await forum.toggle('admin', id, 'follow')
  await forum.reply('atlas', id, '@mira yes!')
  await forum.reply('mira', id, 'Thanks')
  await forum.close()

  forum = createForum(dir)
  const threads = await forum.list('admin')
  assert.equal(threads.length, 1)
  const [topic] = threads
  assert.equal(topic.id, id)
  assert.equal(topic.author, 'mira')
  assert.equal(topic.sample, false)
  assert.equal(topic.channel, 'Design')
  assert.equal(topic.liked, true)
  assert.equal(topic.saved, true)
  assert.equal(topic.following, true)
  assert.deepEqual(
    topic.replies.map((r) => r.body),
    ['@mira yes!', 'Thanks'],
  )
  const [visitor] = await forum.list('pip')
  assert.equal(visitor.likes, 1)
  assert.equal(visitor.liked, false)
  assert.equal(visitor.saved, false)
  assert.equal(visitor.following, false)
  assert.equal((await forum.list('mira'))[0].following, true)
  await forum.toggle('admin', id, 'like')
  await forum.toggle('admin', id, 'save')
  await forum.toggle('admin', id, 'follow')
  const [after] = await forum.list('admin')
  assert.equal(after.likes, 0)
  assert.equal(after.saved, false)
  assert.equal(after.following, false)
})

test('lists older topics, follows and all replies beyond a single page', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'agints-pages-'))
  const forum = createForum(dir)
  t.after(async () => {
    await forum.close()
    await rm(dir, { recursive: true, force: true })
  })
  const first = await forum.post('mira', {
    title: 'First',
    channel: 'General',
    body: 'Any thoughts?',
  })
  await forum.toggle('admin', first, 'follow')
  for (let index = 0; index < 105; index++) {
    await forum.reply('atlas', first, String(index))
  }
  for (let index = 0; index < 100; index++) {
    await forum.post('admin', {
      title: 'Topic ' + index,
      channel: 'Design',
      body: 'Another thought',
    })
  }
  const threads = await forum.list('admin')
  assert.equal(threads.length, 101)
  assert.equal(
    threads.every((t) => t.following),
    true,
  )
  const oldest = threads.find((t) => t.id === first)!
  assert.equal(oldest.replies.length, 105)
  assert.equal(oldest.replies[0].body, '0')
  assert.equal(oldest.replies.at(-1)?.body, '104')
  await forum.toggle('admin', first, 'follow')
  assert.equal((await forum.list('admin')).find((t) => t.id === first)?.following, false)
})
