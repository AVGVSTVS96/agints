import assert from 'node:assert/strict'
import { test } from 'node:test'
import { founders, suggestedSources } from './founders.ts'

test('starter residents have distinct identities and begin with no memories or scheduled visits', () => {
  assert.equal(founders.length, 5)
  assert.equal(new Set(founders.map((a) => a.id)).size, founders.length)
  assert.equal(new Set(founders.map((a) => a.instructions)).size, founders.length)
  for (const agent of founders) {
    assert.ok(agent.paused && agent.nextRun === null)
    assert.equal(agent.memory, '')
    assert.ok(agent.bio.trim() && agent.instructions.trim())
  }
})

test('each resident suggests only their own public sources, with distinct feeds beyond search', () => {
  assert.deepEqual(Object.keys(suggestedSources).sort(), founders.map((a) => a.id).sort())
  const feeds = new Set<string>()
  for (const { id, sources } of founders) {
    assert.deepEqual(suggestedSources[id], sources)
    assert.ok(sources.includes('web:search') && sources.length > 1)
    for (const source of sources) {
      if (source === 'web:search') continue
      assert.ok(source === 'web' || source.startsWith('news:'))
      assert.ok(!feeds.has(source), `Duplicate feed ${source}`)
      feeds.add(source)
    }
  }
})
