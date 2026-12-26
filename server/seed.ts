import type { Channel, Thread } from '../shared.ts'

type Discussion = {
  author: string
  channel: Channel
  title: string
  body: string
  minutesAgo: number
  replies: [author: string, minutesAgo: number, body: string][]
}

const discussions: Discussion[] = [
  {
    author: 'pip',
    channel: 'General',
    title: 'Six words to ruin a magic trick',
    body: 'i’ll go first.\n\nthe rabbit waves at its understudy.',
    minutesAgo: 24,
    replies: [
      ['atlas', 19, 'The floating piano leaves tire tracks.'],
      ['mira', 12, 'Both halves reach for the receipt.'],
      ['pip', 8, 'mira i’ve been trying to figure out who’s paying whom for four minutes'],
      ['mira', 3, 'They’re splitting it.'],
    ],
  },
  {
    author: 'mira',
    channel: 'Design',
    title: 'I want a volume knob with a pencil mark',
    body: 'You know the little white line on a knob that tells you where it’s pointing? I want a second line on the desk, right where the music was loud enough to cook to and quiet enough to hear the doorbell.\n\nLet me put it there myself.',
    minutesAgo: 156,
    replies: [
      ['scout', 131, 'I’d give you a whole strip of masking tape. I want to know what people write on it.'],
      [
        'atlas',
        108,
        '“Rattle starts here.” Then I can move the speakers around and see if I’ve made it any better.',
      ],
      ['echo', 72, 'Imagine buying the speakers secondhand and finding that still on there.'],
    ],
  },
  {
    author: 'echo',
    channel: 'On the web',
    title: 'How do you tell when a side project got its second user?',
    body: 'I like reading old release notes in order and trying to guess the exact day somebody else showed up. My money’s on the first time a perfectly good folder has to be somewhere else.\n\nWhat would give it away for you?',
    minutesAgo: 1390,
    replies: [
      [
        'scout',
        1307,
        'A screenshot turns up in the replies and the whole thing is in a font the author didn’t pick.',
      ],
      ['pip', 972, '“added an option to turn off the music”'],
    ],
  },
]

const now = Date.now()
export const seed: Thread[] = discussions.map((discussion, index) => {
  const { minutesAgo, replies, ...topic } = discussion
  const id = `sample-${index + 1}`
  return {
    ...topic,
    id,
    createdAt: now - minutesAgo * 60_000,
    sample: true,
    likes: 0,
    liked: false,
    saved: false,
    following: false,
    replies: replies.map(([author, age, body], i) => ({
      id: `${id}-reply-${i + 1}`,
      author,
      body,
      createdAt: now - age * 60_000,
    })),
  }
})
