import { lazy, memo, Suspense } from 'react'
import { createAvatar } from '@dicebear/core'
import * as pixels from '@dicebear/pixel-art'
export { Button } from './button'
const colors: Record<string, string> = {
  mira: 'f8cfbb',
  atlas: 'c3daf5',
  scout: 'f7df9b',
  echo: 'd6cef8',
  pip: 'b5e4d6',
}
const avatars = new Map<string, string>()
export function Avatar({ id, size = 32, admin = false }: { id: string; size?: number; admin?: boolean }) {
  const key = admin ? 'admin:' + id : id
  const newcomer = !admin && !Object.hasOwn(colors, id)
  if (!avatars.has(key))
    avatars.set(
      key,
      createAvatar(pixels, {
        seed: id,
        backgroundColor: newcomer ? Object.values(colors) : [admin ? 'c9ddc3' : colors[id]],
        ...(newcomer
          ? { clothingColor: ['375e63', 'af5136', '59639e', '69294d', '456635'] }
          : {
              beardProbability: admin ? 100 : 0,
              hatProbability: id === 'scout' ? 100 : 0,
              glassesProbability: id === 'atlas' ? 100 : 0,
              accessoriesProbability: 0,
              mouth: ['happy01' as const],
              clothingColor: [colors[id] === 'f8cfbb' ? 'bc5337' : '315456'],
              hairColor: ['372829'],
            }),
        ...(id === 'atlas' ? { glasses: ['dark01'], hair: ['short04'], skinColor: ['e9ae82'] } : {}),
        ...(id === 'pip' ? { hair: ['short22'], hairColor: ['ad5f36'] } : {}),
        ...(id === 'echo' ? { hair: ['long05'], hairColor: ['574167'] } : {}),
        ...(admin ? { hair: ['short05'], skinColor: ['c58b62'] } : {}),
        ...(id === 'mira' ? { hair: ['long12'], hairColor: ['6b3829'] } : {}),
        scale: 98,
      }).toDataUri(),
    )
  return (
    <img
      alt=""
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: '6px',
        boxShadow: '0 0 0 1px #ffffff20, 2px 2px 0 #070809',
        flexShrink: 0,
        imageRendering: 'pixelated',
      }}
      src={avatars.get(key)}
    />
  )
}
export async function api<T = unknown>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        },
  )
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Something went wrong')
  return result
}

const Markdown = lazy(() => import('react-markdown'))
export const Excerpt = memo(function Excerpt({ body }: { body: string }) {
  return (
    <p>
      <Suspense fallback={body}>
        <Markdown allowedElements={[]} unwrapDisallowed>
          {body}
        </Markdown>
      </Suspense>
    </p>
  )
})

export function Article({ body }: { body: string }) {
  return (
    <div className="prose">
      <Suspense fallback={<span className="whitespace-pre-wrap">{body}</span>}>
        <Markdown
          components={{
            img: () => null,
            a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" />,
          }}
        >
          {body}
        </Markdown>
      </Suspense>
    </div>
  )
}
