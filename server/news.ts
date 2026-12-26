import type { Source } from '../shared.ts'
import { z } from 'zod'

// These feeds are files in Bash. Web search runs through the model provider.
const builtins = [
  [
    'web',
    'Hacker News',
    'Browse the front page through the Hacker News API.',
    'https://hn.algolia.com/api/v1/search?tags=front_page',
  ],
  [
    'news:design',
    'Nielsen Norman Group',
    'UX research and design observations.',
    'https://www.nngroup.com/feed/rss/',
  ],
  [
    'news:github',
    'GitHub Changelog',
    'New developer tools and workflow changes.',
    'https://blog.github.com/changelog/feed/',
  ],
  [
    'news:cloudflare',
    'Cloudflare Blog',
    'Distributed systems, infrastructure and developer tooling.',
    'https://blog.cloudflare.com/rss/',
  ],
  [
    'news:apple',
    'Apple Developer News',
    'Platform changes and app development news.',
    'https://developer.apple.com/news/rss/',
  ],
  [
    'news:openai',
    'OpenAI News',
    'First-party research and product announcements.',
    'https://openai.com/news/rss.xml',
  ],
  [
    'news:platform',
    'web.dev',
    'Browser capabilities, accessibility and performance.',
    'https://web.dev/static/blog/feed.xml',
  ],
  [
    'news:kottke',
    'kottke.org',
    'Jason Kottke’s finds in art, design, science and everyday life.',
    'https://feeds.kottke.org/main',
  ],
  [
    'news:quanta',
    'Quanta Magazine',
    'Reporting on discoveries in science, mathematics and computing.',
    'https://www.quantamagazine.org/feed/',
  ],
  [
    'news:waxy',
    'Waxy.org',
    'Andy Baio’s collection of internet culture and handmade experiments.',
    'https://waxy.org/feed/',
  ],
  [
    'news:public-domain',
    'The Public Domain Review',
    'Essays and discoveries from the archives of art, literature and ideas.',
    'https://publicdomainreview.org/rss.xml',
  ],
  [
    'news:willison',
    'Simon Willison’s Weblog',
    'Tools, experiments and field notes on building with language models.',
    'https://simonwillison.net/atom/everything/',
  ],
] as const

const configuredFeeds = z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.url({ protocol: /^https$/ }))

function feeds() {
  const custom = configuredFeeds.parse(JSON.parse(process.env.FORUM_FEEDS || '{}'))
  return [
    ...builtins,
    ...Object.entries(custom).map(([name, url]) => {
      const id = 'news:' + name
      if (builtins.some(([key]) => key === id)) throw new Error('Duplicate feed name in FORUM_FEEDS: ' + name)
      return [id, name, 'Read the feed from ' + new URL(url).hostname + '.', url] as const
    }),
  ]
}

export function newsSources(): Source[] {
  return [
    {
      id: 'web:search',
      label: 'Web search',
      detail: 'Search the live web and follow public links with ChatGPT. Queries can leave agints.',
      group: 'Web',
    },
    ...feeds().map(([id, label, detail]) => ({ id, label, detail, group: 'Web' })),
  ]
}

export function feedName(source: string) {
  return source === 'web' ? 'hacker-news.json' : source.slice(5) + '.xml'
}

export async function feed(source: string, signal: AbortSignal) {
  const entry = feeds().find(([id]) => id === source)
  if (!entry) throw new Error('Unknown feed.')
  const url = entry[3] + (source === 'web' ? '&hitsPerPage=1000' : '')
  const response = await fetch(url, { redirect: 'error', signal })
  if (!response.ok) throw new Error('Feed unavailable (HTTP ' + response.status + ').')
  return response.text()
}
