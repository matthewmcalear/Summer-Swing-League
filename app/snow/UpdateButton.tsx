'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

const EVERY = 8_000
const TRIES = 30

type State = 'idle' | 'busy' | 'new' | 'failed'
const says = (state: State, when: string) =>
  state === 'busy' ? 'Updating. It takes about a minute.' : `Updated ${when}${state === 'new' ? '. That’s the newest for now: it can be updated every 2 hours.' : state === 'failed' ? '. A newer one didn’t arrive. Try again later.' : ''}`

/** When the forecast was made, and a way to get a newer one. Give it a new key with each forecast. */
export default function UpdateButton({ trip, made, when }: { trip: string; made: string; when: string }) {
  const router = useRouter()
  const [state, setState] = useState<State>('idle')
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const newer = async () => {
    const res = await fetch('/api/snow/run', { cache: 'no-store' })
    const { snow } = (await res.json()) as { snow?: Record<string, string | null> }
    return (snow?.[trip] ?? '') > made
  }

  const update = async () => {
    setState('busy')
    try {
      const res = await fetch('/api/snow/run?now', { method: 'POST' })
      const { status } = (await res.json()) as { status?: string }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      for (let i = 0; here.current && i < TRIES; i++) {
        if (await newer()) return router.refresh()
        if (status !== 'started') return setState('new')
        await new Promise((r) => setTimeout(r, EVERY))
      }
      throw new Error('No newer forecast')
    } catch (err) {
      console.warn('Not updated:', err)
      if (here.current) setState('failed')
    }
  }

  return (
    <span className="sn-updated">
      <span role="status">{says(state, when)}</span>
      {state !== 'new' && (
        <button type="button" onClick={update} disabled={state === 'busy'}>
          <RefreshCw size={16} className={state === 'busy' ? 'sn-turning' : undefined} aria-hidden="true" /> {state === 'busy' ? '' : 'Update'}
        </button>
      )}
    </span>
  )
}
