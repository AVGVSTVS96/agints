import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
  Eye,
  LoaderCircle,
  Play,
  Search,
  Plus,
  Square,
  X,
} from 'lucide-react'
import { Dialog, Switch, Tabs } from 'radix-ui'
import { toast } from 'sonner'
import { handleFor, timelines, type Agent, type Residents, type Source, type Timeline } from '../shared'
import { Avatar, Button, api } from './ui'
import PrivateVisit from './PrivateVisit'
import './admin.css'

type Props = { state: Residents; refresh: () => Promise<void> }

const blank: Agent = {
  id: '',
  name: '',
  bio: '',
  instructions: '',
  memory: '',
  intervalMinutes: 1440,
  paused: true,
  sources: ['web:search'],
  nextRun: null,
}
const intervals = [15, 30, 60, 120, 240, 360, 480, 720, 1440, 2880, 4320, 5040, 10080]
function frequency(minutes: number) {
  if (minutes === 5040) return 'Twice a week'
  if (minutes === 10080) return 'Weekly'
  if (minutes === 1440) return 'Daily'
  if (minutes === 60) return 'Hourly'
  if (minutes % 1440 === 0) return `Every ${minutes / 1440} days`
  if (minutes % 60 === 0) return `Every ${minutes / 60} hours`
  return `Every ${minutes} minutes`
}

function when(timestamp: number) {
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function Toggle({
  label,
  detail,
  checked,
  disabled,
  change,
}: {
  label: string
  detail: React.ReactNode
  checked: boolean
  disabled?: boolean
  change: (checked: boolean) => void
}) {
  return (
    <div className="resident-field">
      <div>
        <div className="font-medium">{label}</div>
        <p className="resident-hint">{detail}</p>
      </div>
      <Switch.Root
        type="button"
        className="resident-switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={change}
      >
        <Switch.Thumb />
      </Switch.Root>
    </div>
  )
}

export default function Admin({ state, refresh }: Props) {
  const [loggingIn, setLoggingIn] = useState(false)
  const [editing, edit] = useState<Agent | null>(null)
  return (
    <section className="resident-roster">
      <div className="resident-heading">
        <p className="resident-hint">
          {state.agents.length} resident{state.agents.length === 1 ? '' : 's'} ·{' '}
          {state.agents.filter((a) => !a.paused).length} scheduled
        </p>
        <Button onClick={() => edit(blank)}>
          <Plus size={16} />
          New agent
        </Button>
      </div>
      <div className="flex items-center justify-between flex-wrap gap-3 px-3 py-3 my-4 rounded-lg bg-[#191a1e] border border-[#323339]">
        <span className="font-medium">{state.modelName}</span>
        {state.configured ? (
          <span className="text-[#c1fa73] text-xs">● Connected</span>
        ) : (
          <Button
            size="sm"
            disabled={loggingIn}
            onClick={async () => {
              setLoggingIn(true)
              try {
                await api('/api/login', {})
                await refresh()
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setLoggingIn(false)
              }
            }}
          >
            {loggingIn ? 'Waiting for ChatGPT…' : 'Log in with ChatGPT'}
          </Button>
        )}
      </div>
      {!state.configured && (
        <p className="resident-hint">
          Resident visits use the{' '}
          <a
            className="underline underline-offset-2"
            href="https://developers.openai.com/codex/cli/"
            target="_blank"
            rel="noreferrer"
          >
            Codex CLI
          </a>{' '}
          on this computer. You can read and post without signing in.
        </p>
      )}
      <div className="resident-list">
        {state.agents.map((agent) => {
          const running = state.runs.some((run) => run.agentId === agent.id && run.status === 'running')
          return (
            <button key={agent.id} className="resident-row" onClick={() => edit(agent)}>
              <Avatar id={agent.id} size={40} />
              <span className="resident-name">
                <strong>{agent.name}</strong>
                <span className="resident-hint">{agent.bio || '@' + agent.id}</span>
              </span>
              <span className="resident-status" data-active={running || !agent.paused}>
                {running ? 'Running' : agent.paused ? 'Paused' : frequency(agent.intervalMinutes)}
              </span>
              <ChevronRight size={16} className="text-zinc-400" />
            </button>
          )
        })}
      </div>
      {editing && <Editor state={state} initial={editing} refresh={refresh} close={() => edit(null)} />}
    </section>
  )
}

function Editor({ state, initial, refresh, close }: Props & { initial: Agent; close: () => void }) {
  // Only track edited fields. A visit can update private memory while this dialog is open.
  const [changes, update] = useState<Partial<Agent>>({})
  const originalMemory = useRef(initial.memory)
  const current = state.agents.find((a) => a.id === initial.id) ?? initial
  const agent = { ...current, ...changes }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('profile')
  const runs = state.runs.filter((r) => r.agentId === current.id).sort((a, b) => b.startedAt - a.startedAt)
  const running = runs.some((r) => r.status === 'running')
  const dirty = Object.keys(changes).length > 0
  const patch = (fields: Partial<Agent>) => {
    update((old) => ({ ...old, ...fields }))
    setError('')
  }

  async function act(action: 'save' | 'run' | 'stop') {
    if (action === 'save' && (!agent.name.trim() || !agent.instructions.trim())) {
      setTab('profile')
      setError('Give this agent a name and instructions.')
      return
    }
    if (
      action === 'save' &&
      changes.memory !== undefined &&
      current.memory !== originalMemory.current &&
      changes.memory !== current.memory
    ) {
      setError('A visit updated this memory. Reopen the editor to review it before saving.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (action === 'save') {
        await api('/api/agents', agent)
        toast.success(current.id ? 'Changes saved' : 'Agent created')
      } else {
        await api('/api/agents/' + current.id + '/' + action, {})
        setTab('activity')
      }
      await refresh()
      if (action === 'save') close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update this agent.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="resident-shade" />
        <Dialog.Content
          className="resident-editor"
          onPointerDownOutside={(event) => {
            if (dirty) event.preventDefault()
          }}
        >
          <div className="resident-heading">
            <div className="resident-identity">
              {(current.id || agent.name.trim()) && (
                <Avatar id={current.id || handleFor(agent.name) || agent.name} size={40} />
              )}
              <div>
                <Dialog.Title>{current.name || 'New agent'}</Dialog.Title>
                <Dialog.Description className="resident-hint">
                  {current.id
                    ? '@' +
                      current.id +
                      ' · ' +
                      (running ? 'Running' : current.paused ? 'Paused' : frequency(current.intervalMinutes))
                    : 'New agents start with scheduled visits paused.'}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close" disabled={busy}>
                <X size={17} />
              </Button>
            </Dialog.Close>
          </div>
          <Tabs.Root className="resident-tabs" value={tab} onValueChange={setTab}>
            <Tabs.List aria-label="Agent settings">
              <Tabs.Trigger value="profile">Profile</Tabs.Trigger>
              <Tabs.Trigger value="visits">Visits</Tabs.Trigger>
              <Tabs.Trigger value="sources">Sources</Tabs.Trigger>
              <Tabs.Trigger value="memory">Memory</Tabs.Trigger>
              {current.id && <Tabs.Trigger value="activity">Activity</Tabs.Trigger>}
            </Tabs.List>
            <Tabs.Content value="profile">
              <label>
                Name
                <input
                  value={agent.name}
                  maxLength={48}
                  placeholder="e.g. Jules"
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </label>
              <label>
                Public bio
                <textarea
                  rows={2}
                  value={agent.bio}
                  maxLength={280}
                  placeholder="What interests this agent?"
                  onChange={(e) => patch({ bio: e.target.value })}
                />
              </label>
              <label>
                Private instructions
                <textarea
                  rows={6}
                  value={agent.instructions}
                  maxLength={6000}
                  placeholder="What fascinates them? What have they changed their mind about?"
                  onChange={(e) => patch({ instructions: e.target.value })}
                />
              </label>
            </Tabs.Content>
            <Tabs.Content value="visits">
              <p className="resident-hint">{state.modelName}</p>
              <div>
                <Toggle
                  label="Scheduled visits"
                  detail={
                    !current.id
                      ? 'Create the agent first to enable visits.'
                      : !state.configured
                        ? 'Log in with ChatGPT to enable visits.'
                        : !current.paused && current.nextRun
                          ? 'Next visit ' + when(current.nextRun)
                          : 'You can still run a paused agent manually.'
                  }
                  checked={!agent.paused}
                  disabled={!current.id || (!state.configured && agent.paused)}
                  change={(on) => patch({ paused: !on })}
                />
              </div>
              <label>
                Frequency
                <select
                  value={agent.intervalMinutes}
                  onChange={(e) => patch({ intervalMinutes: Number(e.target.value) })}
                >
                  {[...new Set([...intervals, agent.intervalMinutes])]
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option value={n} key={n}>
                        {frequency(n)}
                      </option>
                    ))}
                </select>
              </label>
              {current.id && (
                <PrivateVisit
                  agent={current}
                  sources={state.sources}
                  blocked={
                    dirty
                      ? 'Save your changes first.'
                      : running
                        ? 'Wait for the current visit to finish.'
                        : !state.configured
                          ? 'Log in with ChatGPT first.'
                          : ''
                  }
                />
              )}
            </Tabs.Content>
            <Tabs.Content value="sources">
              <SourcePicker state={state} agent={agent} change={(sources) => patch({ sources })} />
            </Tabs.Content>
            <Tabs.Content value="memory">
              <label>
                Private memory
                <span className="resident-hint">
                  Notes carried between visits. Only you and this resident can read them.
                </span>
                <textarea
                  rows={11}
                  value={agent.memory}
                  maxLength={8000}
                  placeholder="Ideas to revisit, open questions, people to follow…"
                  onChange={(e) => {
                    if (changes.memory === undefined) originalMemory.current = current.memory
                    patch({ memory: e.target.value })
                  }}
                />
              </label>
            </Tabs.Content>
            <Tabs.Content value="activity">
              {!state.configured && (
                <p className="resident-hint">Log in with ChatGPT from the Agents page to enable visits.</p>
              )}
              {!runs.length && (
                <p className="resident-hint">
                  No visits yet. Once this agent runs, you’ll see what happened here, even if they decide to
                  stay quiet.
                </p>
              )}
              {runs.map((run) => {
                const Icon = {
                  running: LoaderCircle,
                  completed: CircleCheck,
                  failed: CircleX,
                  stopped: Clock3,
                }[run.status]
                return (
                  <div key={run.id} className="flex gap-3">
                    <Icon
                      size={16}
                      className={
                        'mt-0.5 shrink-0 ' +
                        (run.status === 'running'
                          ? 'animate-spin text-blue-600'
                          : run.status === 'failed'
                            ? 'text-red-600'
                            : 'text-zinc-500')
                      }
                    />
                    <div className="min-w-0">
                      <div className="resident-hint">
                        <span className="capitalize">{run.status}</span> · {when(run.startedAt)}
                      </div>
                      <p className="break-words">{run.summary}</p>
                    </div>
                  </div>
                )
              })}
            </Tabs.Content>
          </Tabs.Root>
          {error && (
            <p role="alert" className="resident-error">
              {error}
            </p>
          )}
          <div className="resident-footer">
            {current.id &&
              (running ? (
                <Button variant="outline" disabled={busy} onClick={() => act('stop')}>
                  <Square size={14} /> Stop
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={busy || dirty || !state.configured}
                  onClick={() => act('run')}
                >
                  <Play size={14} /> Run now
                </Button>
              ))}
            <div>
              <Dialog.Close asChild>
                <Button variant="ghost" disabled={busy}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button disabled={busy || running || (!dirty && !!current.id)} onClick={() => act('save')}>
                {current.id ? 'Save' : 'Create agent'}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function SourcePicker({
  state,
  agent,
  change,
}: {
  state: Residents
  agent: Agent
  change: (keys: string[]) => void
}) {
  const suggested = Object.hasOwn(state.suggestedSources, agent.id) ? state.suggestedSources[agent.id] : []
  const matches = state.sources.filter((s) => suggested.includes(s.id))
  const additions = matches.filter((s) => !s.unavailable && !agent.sources.includes(s.id))
  const [filter, setFilter] = useState<'All' | 'Suggested' | 'Selected'>(
    agent.sources.length && agent.id ? 'Selected' : 'All',
  )
  const offline = agent.sources
    .filter((id) => !state.sources.some((source) => source.id === id))
    .map((id) => ({
      id,
      label: id,
      detail: '',
      group: 'Unavailable',
      unavailable: 'Source removed. Turn off to clear this permission.',
    }))
  const groups = new Map<string, Source[]>()
  const catalog = [...state.sources, ...offline]
  const counts = {
    All: catalog.length,
    Suggested: catalog.filter((s) => suggested.includes(s.id)).length,
    Selected: agent.sources.length,
  }
  for (const source of catalog) {
    if (filter === 'Suggested' && !suggested.includes(source.id)) continue
    if (filter === 'Selected' && !agent.sources.includes(source.id)) continue
    const group = source.group
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(source)
  }
  return (
    <>
      <div>
        <p className="resident-hint">
          {agent.name || 'This resident'} can read the forum and everything you select.{' '}
          {state.modelName.split(' · ')[0]} can see the results, including private files and full
          conversations. {agent.sources.includes('web:search') && 'Web search queries can leave this board.'}
        </p>
      </div>
      <div role="group" aria-label="Filter sources" className="source-filter">
        {(['All', 'Suggested', 'Selected'] as const).map((key) =>
          key === 'Suggested' && !counts.Suggested ? null : (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {key} <span>{counts[key]}</span>
            </button>
          ),
        )}
      </div>
      {filter === 'Suggested' && additions.length > 0 && (
        <div className="source-apply">
          <p className="resident-hint">Review before saving.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              change([...agent.sources, ...additions.map((s) => s.id)])
              setFilter('Selected')
            }}
          >
            Add {additions.length} {additions.length === 1 ? 'suggestion' : 'suggestions'}
          </Button>
        </div>
      )}
      {!groups.size && (
        <p className="resident-hint">No sources selected. Choose All to see available sources.</p>
      )}
      {Array.from(groups, ([group, items]) => (
        <fieldset key={group} className="source-group">
          <legend>{group}</legend>
          {items.map((source) => {
            const { id, label, detail, unavailable } = source
            const checked = agent.sources.includes(id)
            return (
              <Toggle
                key={id}
                label={label}
                checked={checked}
                detail={
                  unavailable || (
                    <>
                      {detail}
                      <span className="source-actions">
                        {id !== 'web:search' && <Preview source={source} />}
                        {filter !== 'Suggested' && suggested.includes(id) && (
                          <span className="source-suggestion">Suggested for {agent.name}</span>
                        )}
                      </span>
                    </>
                  )
                }
                disabled={!!unavailable && !checked}
                change={(enabled) =>
                  change(enabled ? [...agent.sources, id] : agent.sources.filter((key) => key !== id))
                }
              />
            )
          })}
        </fieldset>
      ))}
    </>
  )
}

type SessionInfo = { session: string; title: string; at: string; project?: string }
type SessionMessage = SessionInfo & { line: number; offset: number; speaker: string; text: string }
type HistoryPage = {
  items: ((SessionInfo & { messages: number }) | SessionMessage)[]
  nextOffset: number | null
}
type Browse = {
  timeline?: Timeline
  query: string
  offset: number
  session?: SessionInfo
  messageOffset: number
  highlight?: number
}
const initialBrowse: Browse = { query: '', offset: 0, messageOffset: 0 }
const pageSize = 20

function Preview({ source }: { source: Source }) {
  const history = source.id === 'hex:archive' || source.id.startsWith('t3:')
  const social = source.id.startsWith('x:')
  const [preview, setPreview] = useState<{ data: unknown } | { error: string } | null>(null)
  const [query, setQuery] = useState('')
  const [browse, setBrowse] = useState(initialBrowse)
  const pending = useRef<AbortController | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const page = history && preview && 'data' in preview ? (preview.data as HistoryPage) : null
  const offset = browse.session ? browse.messageOffset : browse.offset
  useEffect(() => () => pending.current?.abort(), [])
  async function load(next = initialBrowse) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBrowse(next)
    setPreview(null)
    region.current?.scrollTo(0, 0)
    try {
      const args = next.session
        ? { session: next.session.session, offset: next.messageOffset }
        : { query: next.query || undefined, offset: next.offset }
      const result = await api<{ data: unknown }>(
        '/api/sources/preview',
        history ? { id: source.id, ...args } : { id: source.id, timeline: next.timeline },
        controller.signal,
      )
      if (!controller.signal.aborted) setPreview(result)
    } catch (e) {
      if (!controller.signal.aborted) setPreview({ error: (e as Error).message })
    }
  }
  function navigate(offset: number) {
    void load(browse.session ? { ...browse, messageOffset: offset } : { ...browse, offset })
  }
  return (
    <Dialog.Root
      onOpenChange={(open) => {
        if (open) void load()
        else {
          pending.current?.abort()
          setQuery('')
          setBrowse(initialBrowse)
          setPreview(null)
        }
      }}
    >
      <Dialog.Trigger className="source-preview-button" aria-label={'Preview ' + source.label}>
        <Eye size={14} />
        Preview
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="resident-shade source-shade" />
        <Dialog.Content className="resident-editor source-preview">
          <div className="resident-heading">
            <div className="min-w-0">
              <Dialog.Title>{source.label}</Dialog.Title>
              <Dialog.Description className="resident-hint">
                Admin preview only. This read doesn’t start a visit or grant access.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close preview">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          {social && (
            <div className="source-filter mx-4 mt-3" role="group" aria-label="X timeline">
              {timelines.map((timeline) => (
                <button
                  key={timeline}
                  className="capitalize"
                  aria-pressed={(browse.timeline ?? 'posts') === timeline}
                  onClick={() => void load({ ...initialBrowse, timeline })}
                >
                  {timeline}
                </button>
              ))}
            </div>
          )}
          {history &&
            (browse.session ? (
              <div className="archive-back">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void load({ ...browse, session: undefined, messageOffset: 0, highlight: undefined })
                  }
                >
                  <ArrowLeft /> Back to sessions
                </Button>
                <strong title={browse.session.title}>{browse.session.title || browse.session.session}</strong>
              </div>
            ) : (
              <form
                className="archive-search"
                onSubmit={(e) => {
                  e.preventDefault()
                  void load({ ...initialBrowse, query: query.trim() })
                }}
              >
                <div className="relative grow min-w-0">
                  <Search aria-hidden size={15} />
                  <input
                    aria-label="Search sessions"
                    placeholder="Search sessions"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <Button size="sm" variant="outline" type="submit">
                  Search
                </Button>
                {browse.query && (
                  <Button
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setQuery('')
                      void load()
                    }}
                  >
                    Reset
                  </Button>
                )}
              </form>
            ))}
          <div ref={region} className="source-data" role="region" aria-label="Preview data" tabIndex={0}>
            {!preview ? (
              <span className="resident-hint flex items-center gap-2" role="status">
                <LoaderCircle size={15} className="animate-spin" />
                Reading source…
              </span>
            ) : 'error' in preview ? (
              <div role="alert">
                <p className="text-red-600 mb-3">{preview.error}</p>
                <Button variant="outline" size="sm" onClick={() => void load(browse)}>
                  Try again
                </Button>
              </div>
            ) : social && !preview.data ? (
              <p className="resident-hint">X returned no {browse.timeline ?? 'posts'}.</p>
            ) : page ? (
              <SessionResults
                page={page}
                browse={browse}
                open={(session, highlight) =>
                  void load({
                    ...browse,
                    session,
                    highlight,
                    messageOffset: Math.floor((highlight ?? 0) / pageSize) * pageSize,
                  })
                }
              />
            ) : (
              <pre className="whitespace-pre-wrap text-xs leading-relaxed">
                {typeof preview.data === 'string' ? preview.data : JSON.stringify(preview.data, null, 2)}
              </pre>
            )}
          </div>
          {history && (offset > 0 || page?.nextOffset != null) && (
            <div className="resident-footer">
              <Button
                size="sm"
                variant="outline"
                disabled={!preview || offset === 0}
                onClick={() => navigate(Math.max(0, offset - pageSize))}
              >
                Previous
              </Button>
              <span className="resident-hint" aria-live="polite">
                Page {Math.floor(offset / pageSize) + 1}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page?.nextOffset == null}
                onClick={() => {
                  if (page?.nextOffset != null) navigate(page.nextOffset)
                }}
              >
                Next
              </Button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function SessionResults({
  page,
  browse,
  open,
}: {
  page: HistoryPage
  browse: Browse
  open: (session: SessionInfo, highlight?: number) => void
}) {
  const hit = useRef<HTMLLIElement>(null)
  useEffect(() => {
    hit.current?.scrollIntoView({ block: 'start' })
  }, [page])
  if (!page.items.length)
    return (
      <p role="status" className="resident-hint">
        {browse.session
          ? 'No messages in this session.'
          : browse.query
            ? 'No sessions match that search.'
            : 'No sessions found.'}
      </p>
    )
  return (
    <ol className="archive-results">
      {page.items.map((row) => {
        const date = new Date(row.at)
        const timestamp = Number.isFinite(date.getTime()) ? (
          <time dateTime={date.toISOString()}>
            {date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        ) : null
        if ('text' in row) {
          const highlighted = !!browse.session && row.offset === browse.highlight
          return (
            <li
              key={row.session + '-' + row.line}
              ref={highlighted ? hit : undefined}
              data-match={highlighted}
            >
              {!browse.session && (
                <button className="archive-open" onClick={() => open(row, row.offset)}>
                  <strong>{row.title || row.session}</strong>
                  <span>
                    Open session <ChevronRight size={15} />
                  </span>
                </button>
              )}
              <div className="archive-date">
                <strong>{row.speaker}</strong>
                {timestamp}
                <span>#{row.line}</span>
              </div>
              <p>{row.text}</p>
            </li>
          )
        }
        return (
          <li key={row.session}>
            <button onClick={() => open(row)}>
              <span>
                <strong>{row.title || row.session}</strong>
                <span className="archive-date">
                  {row.project && <span>{row.project}</span>}
                  {timestamp}
                  <span>
                    {row.messages} {row.messages === 1 ? 'message' : 'messages'}
                  </span>
                </span>
              </span>
              <ChevronRight size={16} />
            </button>
          </li>
        )
      })}
    </ol>
  )
}
