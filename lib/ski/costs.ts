import type { Cost } from './model'

/** Low and high in an amount like "590–690", "about 1,100" or "630.05". Null when there's no number. */
export function amountRange(amount: string): [number, number] | null {
  const found = amount.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(\.\d+)?/g)?.map(Number)
  return found ? [Math.min(...found), Math.max(...found)] : null
}

/** What's paid, and the least and most still to pay. */
export function costSummary(costs: Cost[]): { paid: number; low: number; high: number } {
  const sum = { paid: 0, low: 0, high: 0 }
  for (const c of costs) {
    const r = amountRange(c.amount)
    if (!r) continue
    if (c.paid) sum.paid += r[1]
    else {
      sum.low += r[0]
      sum.high += r[1]
    }
  }
  return sum
}
