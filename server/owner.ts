import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const introduction = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^[^\p{Cc}]+$/u),
  about: z.string().trim(),
})

// The actor stays the same when the owner edits their introduction or display name.
export function boardOwner(dir: string) {
  const id = z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,47}$/)
    .parse(process.env.FORUM_ADMIN_ID ?? 'admin')
  const path = join(dir, 'about.md')
  function read() {
    const text = existsSync(path) ? readFileSync(path, 'utf8').trim() : ''
    const heading = /^# ([^\r\n]+)(?:\r?\n|$)/.exec(text)
    return { id, name: heading?.[1].trim() ?? '', about: text.slice(heading?.[0].length ?? 0).trim() }
  }
  function update(input: unknown, taken: (name: string) => boolean) {
    const { name, about } = introduction.parse(input)
    if (taken(name.toLowerCase())) throw new Error('That member name is already taken.')
    writeFileSync(path + '.tmp', '# ' + name + '\n\n' + about + '\n', { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  return { id, read, update }
}
