import { describe, expect, it } from 'vitest'
import { EMPTY, applyAction, cleanTrip, parseAction, parseImport, sortTrips, when, type Trip } from './model'

const spot = { id: 'hill', name: 'Hill', lat: 46, lon: -74, elev: 800 }
const raw = (over: Record<string, unknown> = {}) => ({ id: 'a', name: 'Trip A', start: '2030-01-05', end: '2030-01-12', spots: [spot], ...over })
const trip = (over: Record<string, unknown> = {}) => cleanTrip(raw(over)) as Trip

describe('cleanTrip', () => {
  it('fills in missing lists and keeps usable fields', () => {
    expect(trip()).toMatchObject({ id: 'a', start: '2030-01-05', days: [], todos: [], links: [] })
  })
  it('needs an id, a name and a forecast place', () => {
    expect(cleanTrip(raw({ id: '../x' }))).toBeNull()
    expect(cleanTrip(raw({ name: ' ' }))).toBeNull()
    expect(cleanTrip(raw({ spots: [{ ...spot, lat: 200 }] }))).toBeNull()
  })
  it('treats impossible or reversed dates as no dates', () => {
    expect(trip({ start: '2030-02-30' }).start).toBeUndefined()
    expect(trip({ start: '2030-01-13' }).start).toBeUndefined()
  })
  it('only keeps web links', () => {
    const links = [{ label: 'ok', url: 'https://example.com/a' }, { label: 'bad', url: 'javascript:alert(1)' }]
    expect(trip({ links }).links).toEqual([{ label: 'ok', url: 'https://example.com/a' }])
    expect(trip({ spots: [{ ...spot, cams: 'https://example.com/cams' }] }).spots[0].cams).toBe('https://example.com/cams')
    expect(trip({ spots: [{ ...spot, cams: 'javascript:alert(1)' }] }).spots[0].cams).toBeUndefined()
  })
  it('sorts days and drops a forecast place the trip does not have', () => {
    const days = [{ date: '2030-01-06', title: 'B', spot: 'nope' }, { date: '2030-01-05', title: 'A', spot: 'hill' }]
    expect(trip({ days }).days.map((d) => [d.title, d.spot])).toEqual([['A', 'hill'], ['B', undefined]])
  })
})

describe('parseImport', () => {
  it('reads one trip or several, with chat text around them', () => {
    expect(parseImport(JSON.stringify(raw()))).toMatchObject({ ok: true })
    const several = 'Here you go:\n```json\n' + JSON.stringify({ trips: [raw(), raw({ id: 'b' })] }) + '\n```\nEnjoy!'
    const result = parseImport(several)
    expect(result.ok && result.trips.map((t) => t.id)).toEqual(['a', 'b'])
  })
  it('explains what is wrong', () => {
    expect(parseImport('hello')).toMatchObject({ ok: false })
    expect(parseImport('{"trips":[]}')).toMatchObject({ ok: false })
    expect(parseImport(JSON.stringify({ trips: [raw(), { id: 'b' }] }))).toMatchObject({ ok: false, error: expect.stringContaining('Trip 2') })
  })
})

describe('changes', () => {
  const start = applyAction(EMPTY, { type: 'import', trips: [trip({ todos: [{ id: 't1', text: 'Book' }, { id: 't2', text: 'Pack' }] })] })

  it('ticks, adds and removes to-dos', () => {
    let d = applyAction(start, { type: 'setTodo', tripId: 'a', id: 't1', done: true })
    d = applyAction(d, { type: 'addTodo', tripId: 'a', id: 'm1', text: 'Wax' })
    d = applyAction(d, { type: 'addTodo', tripId: 'a', id: 'm1', text: 'Wax' })
    d = applyAction(d, { type: 'removeTodo', tripId: 'a', id: 't2' })
    expect(d.trips[0].todos.map((t) => [t.id, t.done])).toEqual([['t1', true], ['m1', false]])
  })
  it('keeps ticks and added to-dos when a newer plan is pasted, and leaves other trips alone', () => {
    let d = applyAction(start, { type: 'import', trips: [trip({ id: 'b', name: 'Trip B' })] })
    d = applyAction(d, { type: 'setTodo', tripId: 'a', id: 't1', done: true })
    d = applyAction(d, { type: 'addTodo', tripId: 'a', id: 'm1', text: 'Wax' })
    d = applyAction(d, { type: 'import', trips: [trip({ name: 'New name', todos: [{ id: 't1', text: 'Book it' }] })] })
    expect(d.trips.map((t) => t.name)).toEqual(['New name', 'Trip B'])
    expect(d.trips[0].todos).toEqual([
      { id: 't1', text: 'Book it', done: true },
      { id: 'm1', text: 'Wax', done: false, mine: true },
    ])
  })
  it('refuses changes it does not understand', () => {
    expect(parseAction({ type: 'setTodo', tripId: 'a', id: 't1', done: 'yes' })).toBeNull()
    expect(parseAction({ type: 'import', trips: [{ id: 'a' }] })).toBeNull()
    expect(parseAction({ type: 'drop' })).toBeNull()
    expect(parseAction(null)).toBeNull()
  })
})

describe('dates', () => {
  it('counts down, then counts the days of the trip', () => {
    expect(when(trip(), '2030-01-01')).toEqual({ kind: 'before', days: 4 })
    expect(when(trip(), '2030-01-05')).toEqual({ kind: 'during', day: 1, of: 8 })
    expect(when(trip(), '2030-01-12')).toEqual({ kind: 'during', day: 8, of: 8 })
    expect(when(trip(), '2030-01-13')).toEqual({ kind: 'past' })
  })
  it('lists coming trips by date, then local hills, then finished trips', () => {
    const trips = [trip({ id: 'old', start: '2029-01-01', end: '2029-01-02' }), trip({ id: 'local', start: undefined }), trip({ id: 'late', start: '2030-03-01', end: '2030-03-02' }), trip()]
    expect(sortTrips(trips, '2030-01-01').map((t) => t.id)).toEqual(['a', 'late', 'local', 'old'])
  })
})
