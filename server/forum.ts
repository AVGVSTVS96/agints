import { board, type Board, type MessageView } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { z } from 'zod'
import { channels, type Channel, type Post, type Reply, type Thread } from '../shared.ts'

const body = z.string().trim().min(1).max(10000)
const topic = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\p{Cc}]+$/u),
  channel: z.enum(channels),
  body,
})

const path = (name: Channel) => name.toLowerCase().replaceAll(' ', '-')
const channelNames = new Map(channels.map((name) => [path(name), name]))

function readMessage(message: MessageView): Reply {
  return {
    id: message.id,
    author: message.by.actor.replace(/^board:client:/, ''),
    body: message.text.replace(/@\[board:client:([a-z0-9_-]+)\]/g, '@$1'),
    createdAt: message.labels.sample_time
      ? Number(message.labels.sample_time)
      : Date.parse(message.createdAt),
  }
}

async function follows(user: Board) {
  const ids = new Set<string>()
  let before: string | undefined
  do {
    const page = await user.inbox.follows({ before })
    for (const item of page.follows) {
      if (item.thread) ids.add(item.thread)
    }
    before = page.older ?? undefined
  } while (before)
  return ids
}

export function createForum(dir: string) {
  const backend = local({ dir })
  const team = board({ backend })

  return {
    async list(actor: string): Promise<Thread[]> {
      const user = team.as(actor)
      const viewer = `board:client:${actor}`
      const followed = await follows(user)
      const result: Thread[] = []
      let before: string | undefined
      do {
        const page = await user.threads({ before, limit: 100 })
        for (const { message, replies, last } of page.threads) {
          if (message.deleted) continue
          const responses = replies > 1 ? (await user.thread(message.id)).replies : last ? [last] : []
          const likes = message.reactions.heart ?? []
          result.push({
            ...readMessage(message),
            title: message.labels.title,
            channel: channelNames.get(message.channel) ?? 'General',
            replies: responses.filter((reply) => !reply.deleted).map(readMessage),
            likes: likes.length,
            liked: likes.includes(viewer),
            saved: message.reactions.bookmark?.includes(viewer) ?? false,
            following: followed.has(message.id),
            sample: !!message.labels.sample_time,
          })
        }
        before = page.older ?? undefined
      } while (before)
      return result.sort((a, b) => b.createdAt - a.createdAt)
    },

    async post(actor: string, post: Post) {
      const { title, channel, body } = topic.parse(post)
      const message = await team.as(actor).post(path(channel), { text: body, labels: { title } })
      return message.id
    },

    async reply(actor: string, id: string, text: string) {
      const message = await team.as(actor).reply(id, body.parse(text))
      return message.id
    },

    async toggle(actor: string, id: string, action: 'like' | 'save' | 'follow') {
      const user = team.as(actor)
      if (action === 'follow') {
        if ((await follows(user)).has(id)) await user.inbox.unfollow({ thread: id })
        else await user.inbox.follow({ thread: id })
        return
      }
      const { message } = await user.thread(id)
      const emoji = action === 'like' ? 'heart' : 'bookmark'
      const remove = message.reactions[emoji]?.includes(`board:client:${actor}`) ?? false
      await user.react(message.id, emoji, { remove })
    },

    close: () => backend.close(),
  }
}

export type Forum = Awaited<ReturnType<typeof createForum>>
