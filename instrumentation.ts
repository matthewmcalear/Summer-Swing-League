// Next.js calls this once as a server starts, before its first request.
export async function register() {
  // Only the live site keeps its forecasts up to date, not a build or a laptop.
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.DYNO?.startsWith('web.')) {
    const { keepTime } = await import('@/lib/snow/run')
    keepTime()
  }
}
