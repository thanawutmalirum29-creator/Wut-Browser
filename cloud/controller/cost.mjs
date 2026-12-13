import { finite, requireValue } from './providers/http.mjs'

const components = ['compute', 'cpu', 'gpu', 'ram', 'storage', 'transfer', 'publicIP', 'turn', 'network', 'other']
export const fresh = (time, now) => Number.isFinite(Date.parse(time)) && Date.parse(time) <= now &&
  now - Date.parse(time) <= 15 * 60_000

// All inputs are USD/hour estimates. Component totals never silently replace
// missing compute rates. Credits and free-tier labels do not lower admission costs.
export function quote(machine, rule, now) {
  const rate = rule?.rate
  const parts = {}
  if (finite(machine?.hourly) != null) parts.compute = machine.hourly
  if (rate) {
    for (const key of components) {
      if (rate[key] == null) continue
      requireValue(finite(rate[key]) !== null)
      if (['cpu', 'ram', 'gpu', 'compute'].includes(key) && parts.compute != null) continue
      parts[key] = rate[key]
    }
  }
  const known = parts.compute != null || parts.cpu != null || parts.gpu != null
  const hourly = known ? Object.values(parts).reduce((a, b) => a + b, 0) : null
  return { currency: 'USD', source: finite(machine?.hourly) != null ? 'provider' : 'operator',
    parts, hourly, daily: hourly == null ? null : hourly * 24, monthly: hourly == null ? null : hourly * 730,
    stoppedHourly: finite(rate?.stoppedHourly), asOf: rate ? rate.asOf ?? null : known ? new Date(now).toISOString() : null,
    verifiedFree: rate?.freeVerified === true && fresh(rate.asOf, now) && hourly === 0 }
}

export function budgetKeys(account) { return [account.provider, account.provider + '/' + account.id] }

export function balances(settings, account, state, now) {
  return budgetKeys(account).map(scope => {
    const snapshot = settings.budgets?.[scope] ?? {}
    const lower = state.limits[scope] ?? {}
    const limits = {}
    for (const field of ['daily', 'monthly']) {
      const cap = finite(snapshot[field])
      limits[field] = cap == null ? null : Math.min(cap, finite(lower[field]) ?? cap)
    }
    const holds = state.holds.filter(h => h.scopes.includes(scope) && h.amount != null)
    const reserved = holds.reduce((n, h) => n + h.amount, 0)
    return { scope, ...limits, asOf: snapshot.asOf, reserved, currency: 'USD',
      spentDay: finite(snapshot.spentDay), spentMonth: finite(snapshot.spentMonth),
      credits: finite(snapshot.credits), remainingStarts: finite(snapshot.remainingStarts) == null
        ? null : snapshot.remainingStarts - holds.length,
      fresh: fresh(snapshot.asOf, now) && new Date(snapshot.asOf).toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10) }
  })
}

export function admission(settings, account, state, cost, now) {
  requireValue(cost.hourly != null && fresh(cost.asOf, now) && account.reserveHours >= 1 &&
    Number.isFinite(account.reserveHours), 'price')
  const amount = Math.ceil(cost.hourly * account.reserveHours * 1e6) / 1e6
  for (const b of balances(settings, account, state, now)) {
    requireValue(b.fresh && b.remainingStarts >= 1, 'quota')
    requireValue(b.daily != null && b.monthly != null && b.spentDay != null && b.spentMonth != null &&
      b.spentDay + b.reserved + amount <= b.daily && b.spentMonth + b.reserved + amount <= b.monthly, 'budget')
  }
  return amount
}
