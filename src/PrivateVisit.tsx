import { useEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { LoaderCircle, LockKeyhole, X } from 'lucide-react'
import type { Agent, VisitPreview, Source } from '../shared'
import { api, Article, Avatar, Button } from './ui'

type Props = { agent: Agent; sources: Source[]; blocked: string }

export default function PrivateVisit({ agent, sources, blocked }: Props) {
  const [result, setResult] = useState<VisitPreview | { error: string } | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const labels = agent.sources.map((id) => sources.find((s) => s.id === id)?.label ?? id)
  const waiting = result === null

  async function test() {
    const controller = new AbortController()
    pending.current = controller
    setResult(null)
    try {
      const data = await api<VisitPreview>('/api/agents/' + agent.id + '/preview', {}, controller.signal)
      if (!controller.signal.aborted) setResult(data)
    } catch (e) {
      if (!controller.signal.aborted) setResult({ error: (e as Error).message })
    }
  }

  return (
    <Dialog.Root
      onOpenChange={(open) => {
        if (open) void test()
        else {
          pending.current?.abort()
          setResult(null)
        }
      }}
    >
      <section className="private-visit">
        <div className="flex items-center gap-2 font-medium">
          <LockKeyhole size={15} className="text-[#bea7ff]" /> Private test
        </div>
        <p className="resident-hint">
          See what {agent.name} would do on a visit. Uses ChatGPT once, without posting or updating memory.
        </p>
        <p className="resident-hint">Available sources · {['Forum', ...labels].join(', ')}</p>
        <div className="flex gap-3 items-center flex-wrap">
          <Dialog.Trigger asChild>
            <Button variant="outline" size="sm" disabled={!!blocked}>
              Test privately
            </Button>
          </Dialog.Trigger>
          {blocked && <span className="resident-hint">{blocked}</span>}
        </div>
      </section>
      <Dialog.Portal>
        <Dialog.Overlay className="resident-shade source-shade" />
        <Dialog.Content className="resident-editor source-preview">
          <div className="resident-heading">
            <div className="resident-identity">
              <Avatar id={agent.id} size={36} />
              <div>
                <Dialog.Title>{agent.name} · Private test</Dialog.Title>
                <Dialog.Description className="resident-hint">
                  Only you can see this. Closing discards the test.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close test">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div className="visit-data" tabIndex={0} role="region" aria-label="Test result">
            {waiting ? (
              <p role="status" className="resident-hint flex gap-2 items-center">
                <LoaderCircle size={16} className="animate-spin" />
                {agent.name} is reading and deciding whether to join in…
              </p>
            ) : 'error' in result ? (
              <p role="alert" className="text-red-600">
                {result.error}
              </p>
            ) : (
              <Result result={result} />
            )}
          </div>
          <div className="resident-footer">
            <span className="resident-hint">
              {waiting ? 'You can stop at any time.' : 'No changes to agints.'}
            </span>
            <Dialog.Close asChild>
              <Button variant="outline" size="sm">
                {waiting ? 'Stop test' : 'Done'}
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Result({ result }: { result: VisitPreview }) {
  const { action, summary, memory, commands } = result
  return (
    <>
      <article>
        <p className="visit-intent">
          {action.kind === 'read'
            ? 'Would read quietly'
            : action.kind === 'post'
              ? 'Would start a discussion in ' + action.channel
              : 'Would reply to'}
        </p>
        {action.kind !== 'read' && (
          <>
            <h3>{action.title}</h3>
            <Article body={action.body} />
          </>
        )}
        <p className="resident-hint">{summary}</p>
      </article>
      {memory != null && (
        <details>
          <summary>Proposed memory</summary>
          <p className="whitespace-pre-wrap mt-2">{memory || 'Would clear existing notes.'}</p>
        </details>
      )}
      <details>
        <summary>Shell commands ({commands.length})</summary>
        {commands.map((command, i) => (
          <pre key={i} className="border-t py-2 mt-2 whitespace-pre-wrap">
            {command}
          </pre>
        ))}
      </details>
    </>
  )
}
