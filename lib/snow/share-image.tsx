import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import type { SnowTrip } from './config'
import { dateSpan, lineShapes, shortDate } from './chart'
import type { Line, TripView } from './job'
import { localNow } from './season'

const W = 1080
const H = 1350
const PAD = 64
const C = { bg: '#eef3f7', card: '#ffffff', ink: '#10222f', ink2: '#4a5d6b', line: '#d5dfe7', deep: '#12344d', snow: '#257de0', usual: '#6d7f8c', trip: '#fbe4c8' }

const font = (file: string) => readFile(join(process.cwd(), 'data/snow/fonts', file))
let fonts: Promise<[Buffer, Buffer, Buffer]> | null = null

const src = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

function Chart({ line, trip, width, height, unit }: { line: Line; trip: SnowTrip; width: number; height: number; unit: string }) {
  const s = lineShapes(line, trip)
  // Shapes are 0 to 100; stretch them here so the lines keep an even width.
  const stretch = (d: string) => d.replace(/([ML])([\d.-]+) ([\d.-]+)/g, (_, c, x, y) => `${c}${((+x * width) / 100).toFixed(1)} ${((+y * height) / 100).toFixed(1)}`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect x="${(s.trip.x * width) / 100}" width="${((s.trip.end - s.trip.x) * width) / 100}" height="${height}" fill="${C.trip}"/>
${s.yTicks.map((t) => `<path d="M0 ${(t.y * height) / 100}H${width}" stroke="${C.line}" stroke-width="2"/>`).join('')}
${s.band && `<path d="${stretch(s.band)}" fill="${C.snow}" fill-opacity=".2"/>`}
<path d="${stretch(s.typical)}" fill="none" stroke="${C.usual}" stroke-width="4"/>
<path d="${stretch(s.projection)}" fill="none" stroke="${C.snow}" stroke-width="5" stroke-dasharray="12 9"/>
<path d="${stretch(s.measured)}" fill="none" stroke="${C.snow}" stroke-width="6" stroke-linejoin="round"/>
${s.now ? `<circle cx="${(s.now.x * width) / 100}" cy="${(s.now.y * height) / 100}" r="10" fill="${C.snow}" stroke="#fff" stroke-width="4"/>` : ''}</svg>`
  return (
    <div style={{ display: 'flex', position: 'relative', width: width + 70, height: height + 44 }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={src(svg)} width={width} height={height} style={{ position: 'absolute', left: 70, top: 0 }} />
      {s.yTicks.map((t, i) => (
        <div key={t.label} style={{ display: 'flex', position: 'absolute', left: 0, width: 58, justifyContent: 'flex-end', top: (t.y * height) / 100 - 16, fontSize: 24, color: C.ink2 }}>
          {i === s.yTicks.length - 1 ? `${t.label} ${unit}` : t.label}
        </div>
      ))}
      {s.xTicks.map((t) => (
        <div key={t.label} style={{ display: 'flex', position: 'absolute', left: 70 + (t.x * width) / 100, top: height + 8, fontSize: 24, color: C.ink2 }}>
          {t.label}
        </div>
      ))}
    </div>
  )
}

const Key = ({ color, label, dash, box }: { color: string; label: string; dash?: boolean; box?: boolean }) => (
  <div style={{ display: 'flex', alignItems: 'center', marginRight: 30, fontSize: 26, color: C.ink2 }}>
    <div style={{ display: 'flex', width: 34, height: box ? 24 : 0, marginRight: 10, background: box ? color : 'transparent', borderTop: box ? 'none' : `6px ${dash ? 'dashed' : 'solid'} ${color}` }} />
    {label}
  </div>
)

const Big = ({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) => (
  <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '22px 26px', background: C.card, borderRadius: 24 }}>
    <div style={{ display: 'flex', fontSize: 30, fontWeight: 600 }}>{label}</div>
    <div style={{ display: 'flex', alignItems: 'baseline', fontFamily: 'Barlow Condensed', fontSize: 104, lineHeight: 1.1 }}>
      {value}
      <div style={{ display: 'flex', fontSize: 52, marginLeft: 6 }}>{unit}</div>
    </div>
    <div style={{ display: 'flex', fontSize: 25, color: C.ink2 }}>{note}</div>
  </div>
)

export async function shareImage(trip: SnowTrip, view: TripView): Promise<ArrayBuffer> {
  fonts ??= Promise.all([font('barlow-latin-500-normal.woff'), font('barlow-latin-600-normal.woff'), font('barlow-condensed-latin-700-normal.woff')])
  const [medium, semi, display] = await fonts
  const made = shortDate(localNow(new Date(view.madeAt), trip.timezone).date)
  const inner = W - PAD * 2

  const body =
    view.kind === 'snowpack' && trip.kind === 'snowpack' ? (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{ display: 'flex', fontSize: 30, color: C.ink2, marginBottom: 16 }}>Snowpack for the trip, compared with a typical winter</div>
        <div style={{ display: 'flex', gap: 18 }}>
          {view.areas.map((a) => (
            <Big key={a.id} label={trip.areas.find((x) => x.id === a.id)?.name ?? ''} value={String(a.tripPercent)} unit="%" note={`${a.percent}% today`} />
          ))}
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: C.ink2, margin: '40px 0 16px' }}>New snow, next 2 weeks</div>
        <div style={{ display: 'flex', flexDirection: 'column', padding: '14px 28px', background: C.card, borderRadius: 24 }}>
          {(() => {
            const rows = trip.areas.flatMap((a) => a.resorts.map((r) => ({ name: r.name, soon: view.areas.find((v) => v.id === a.id)?.resorts[r.id]?.soon ?? null })))
            const top = Math.max(1, ...rows.map((r) => r.soon?.hi ?? 0))
            const bar = 400
            return rows.map((r, i) => (
              <div key={r.name} style={{ display: 'flex', alignItems: 'center', height: 122, borderTop: i ? `2px solid ${C.line}` : 'none' }}>
                <div style={{ display: 'flex', width: 230, fontSize: 32, fontWeight: 600 }}>{r.name}</div>
                <div style={{ display: 'flex', position: 'relative', width: bar, height: 44 }}>
                  <div style={{ display: 'flex', position: 'absolute', left: 0, width: ((r.soon?.mid ?? 0) / top) * bar, height: 44, background: C.snow, borderRadius: 6 }} />
                  <div style={{ display: 'flex', position: 'absolute', left: ((r.soon?.lo ?? 0) / top) * bar, width: (((r.soon?.hi ?? 0) - (r.soon?.lo ?? 0)) / top) * bar, top: 20, height: 4, background: C.ink }} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', flex: 1, justifyContent: 'flex-end' }}>
                  <div style={{ display: 'flex', fontFamily: 'Barlow Condensed', fontSize: 50 }}>{r.soon ? `${Math.round(r.soon.mid)} cm` : 'No forecast'}</div>
                  {r.soon && <div style={{ display: 'flex', width: 116, justifyContent: 'flex-end', fontSize: 25, color: C.ink2 }}>{`${Math.round(r.soon.lo)} to ${Math.round(r.soon.hi)}`}</div>}
                </div>
              </div>
            ))
          })()}
        </div>
        <div style={{ display: 'flex', marginTop: 22, fontSize: 26, color: C.ink2 }}>Bars show the middle estimate. Lines show the likely range.</div>
      </div>
    ) : view.kind === 'depth' ? (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{ display: 'flex', gap: 18 }}>
          <Big label="On the ground now" value={String(view.reading)} unit="cm" note={`${view.percent}% of normal`} />
          <Big label="For the trip" value={String(view.trip.mid)} unit="cm" note={`Likely ${view.trip.lo} to ${view.trip.hi} cm`} />
          <Big label="New, next 2 weeks" value={String(Math.round(view.snow.soon?.mid ?? 0))} unit="cm" note={`Likely ${Math.round(view.snow.soon?.lo ?? 0)} to ${Math.round(view.snow.soon?.hi ?? 0)} cm`} />
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: C.ink2, margin: '40px 0 16px' }}>{`Snow depth at ${trip.kind === 'depth' ? `${trip.station.elev.toLocaleString('en-US')} m` : ''}`}</div>
        <div style={{ display: 'flex', flexDirection: 'column', padding: '34px 30px 24px 22px', background: C.card, borderRadius: 24 }}>
          <Chart line={view.line} trip={trip} width={inner - 122} height={500} unit="" />
          <div style={{ display: 'flex', marginTop: 14 }}>
            <Key color={C.snow} label="This winter" />
            <Key color={C.snow} label="Projection" dash />
            <Key color={C.usual} label="Typical" />
            <Key color={C.trip} label="Trip" box />
          </div>
        </div>
      </div>
    ) : (
      <div style={{ display: 'flex' }} />
    )

  const image = new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: W, height: H, background: C.bg, color: C.ink, fontFamily: 'Barlow', fontWeight: 500 }}>
        <div style={{ display: 'flex', flexDirection: 'column', padding: `52px ${PAD}px 40px`, background: C.deep, color: '#fff' }}>
          <div style={{ display: 'flex', fontFamily: 'Barlow Condensed', fontSize: 92, lineHeight: 1.05 }}>{trip.title}</div>
          <div style={{ display: 'flex', marginTop: 8, fontSize: 34, color: '#cfe0ec' }}>{`Snow forecast for ${dateSpan(trip.start, trip.end)}`}</div>
        </div>
        <div style={{ display: 'flex', flex: 1, padding: `40px ${PAD}px 0` }}>{body}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: `0 ${PAD}px 44px`, fontSize: 28, color: C.ink2 }}>
          <div style={{ display: 'flex', color: C.ink, fontWeight: 600 }}>sslgolf.com/snow</div>
          <div style={{ display: 'flex' }}>{`Updated ${made}`}</div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: 'Barlow', data: medium as unknown as ArrayBuffer, weight: 500, style: 'normal' },
        { name: 'Barlow', data: semi as unknown as ArrayBuffer, weight: 600, style: 'normal' },
        { name: 'Barlow Condensed', data: display as unknown as ArrayBuffer, weight: 700, style: 'normal' },
      ],
    },
  )
  return image.arrayBuffer()
}
