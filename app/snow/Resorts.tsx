'use client'

import { useState } from 'react'

/** New snow at one resort, with a switch where an area has more than one. */
export default function Resorts({ resorts }: { resorts: { id: string; name: string; report: string; body: React.ReactNode }[] }) {
  const [id, setId] = useState(resorts[0]?.id)
  const r = resorts.find((x) => x.id === id) ?? resorts[0]
  if (!r) return null
  return (
    <section className="sn-card">
      <div className="sn-resort">
        <h3>{resorts.length > 1 ? 'New snow' : `New snow at ${r.name}`}</h3>
        {resorts.length > 1 && (
          <div className="sn-pick-one" role="group" aria-label="Resort">
            {resorts.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === r.id} onClick={() => setId(x.id)}>
                {x.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div key={r.id}>{r.body}</div>
      <a className="sn-out" href={r.report} target="_blank" rel="noopener noreferrer">
        {r.name} snow report
      </a>
    </section>
  )
}
