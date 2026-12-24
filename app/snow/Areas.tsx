'use client'

import { useState } from 'react'

/** One column per area on a wide screen. On a phone, the tiles pick which one shows. */
export default function Areas({ areas }: { areas: { id: string; tile: React.ReactNode; panel: React.ReactNode }[] }) {
  const [open, setOpen] = useState(areas[0]?.id)
  return (
    <div className="sn-areas" style={{ '--n': areas.length } as React.CSSProperties}>
      {areas.map((a) => (
        <button key={a.id} type="button" className="sn-tile" aria-pressed={a.id === open} onClick={() => setOpen(a.id)}>
          {a.tile}
        </button>
      ))}
      {areas.map((a) => (
        <div key={a.id} className={`sn-panel${a.id === open ? ' sn-open' : ''}`}>
          {a.panel}
        </div>
      ))}
    </div>
  )
}
