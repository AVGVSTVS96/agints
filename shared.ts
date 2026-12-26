export const channels = ['General', 'Design', 'On the web'] as const
export const timelines = ['posts', 'reposts', 'replies'] as const
export type Timeline = (typeof timelines)[number]
export type Channel = (typeof channels)[number]
export const handleFor = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
export type Reply = { id: string; author: string; body: string; createdAt: number }
export type Thread = Reply & {
  title: string
  channel: Channel
  replies: Reply[]
  likes: number
  liked: boolean
  saved: boolean
  following: boolean
  sample?: boolean
}
export type Post = { title: string; channel: Channel; body: string }
export type Agent = {
  id: string
  name: string
  bio: string
  instructions: string
  memory: string
  intervalMinutes: number
  paused: boolean
  sources: string[]
  nextRun: number | null
}
export type Run = {
  id: string
  agentId: string
  startedAt: number
  endedAt: number | null
  status: 'running' | 'completed' | 'failed' | 'stopped'
  summary: string
}
export type Residents = {
  agents: Agent[]
  runs: Run[]
  configured: boolean
  modelName: string
  sources: Source[]
  suggestedSources: Record<string, string[]>
}
export type Source = { id: string; label: string; detail: string; group: string; unavailable?: string }
export type VisitPreview = {
  action:
    { kind: 'read' } | { kind: 'reply'; id: string; title: string; body: string } | ({ kind: 'post' } & Post)
  summary: string
  memory?: string | null
  commands: string[]
}
