import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { providers } from './providers/index.mjs'
import { Failure, requireValue } from './providers/http.mjs'
import { admission, balances, budgetKeys, quote } from './cost.mjs'
import { runtime, secret } from './guard.mjs'

const same = (a, b) => a.id === b.id && a.region === b.region
const writes = ['create', 'start', 'stop', 'restart', 'delete']
const demandRule = rule => rule.automation === true && rule.onDemand === true && !!rule.pool
const label = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v)
const identity = ({ id, provider, owner, regions }) => ({ id, provider, owner, regions })
const permitted = (account, machine) => {
  const rule = account.hosts?.find(h => same(h, machine))
  return rule?.allow?.filter(a => writes.includes(a) && a !== 'create' && machine.actions.includes(a) &&
    (!['stop', 'restart'].includes(a) || (rule.origin && rule.drainKeyFile))) ?? []
}
export function validate(settings, registry = providers) {
  const seen = new Set()
  for (const a of settings.accounts) {
    requireValue(label(a.id) && label(a.owner) && registry.has(a.provider) && !seen.has(a.id) &&
      !seen.has(a.provider + '/' + a.owner), 'identity')
    seen.add(a.id)
    seen.add(a.provider + '/' + a.owner)
    const unique = new Set()
    for (const rule of [...(a.hosts ?? []), ...(a.templates ?? [])]) {
      const key = rule.region + '/' + rule.id
      requireValue(label(rule.id) && label(rule.region) && !unique.has(key), 'identity')
      unique.add(key)
    }
  }
  return settings
}

export function fleet({ settings, journal, registry = providers, probe = runtime, now = Date.now,
  credentials = a => JSON.parse(secret(a.credentialFile)),
  recoveryEvent = path => JSON.parse(secret(path)) }) {
  const locks = new Set()
  const state = journal.data

  function limits(config, account, body) {
    const scope = body.scope
    requireValue(budgetKeys(account).includes(scope))
    const caps = config.budgets?.[scope]
    for (const k of ['daily', 'monthly']) {
      requireValue(Number.isFinite(body[k]) && body[k] >= 0 && Number.isFinite(caps?.[k]) && body[k] <= caps[k], 'budget')
    }
    state.limits[scope] = { daily: body.daily, monthly: body.monthly }
    journal.save()
    return { budgets: balances(config, account, state, now()) }
  }

  // Only a fresh, private owner-side incident can wake an interrupted machine.
  // Lost player connections or a public directory outage are never machine signals.
  function recovery(account, host, time) {
    requireValue(host.automation === true && host.autoRecover === true && host.recoveryFile &&
      host.allow?.includes('start'), 'denied')
    const event = recoveryEvent(host.recoveryFile)
    const detected = Date.parse(event.detectedAt)
    requireValue(label(event.incident) && event.enabled === true && event.cause === 'provider-interruption' &&
      event.provider === account.provider && event.owner === account.owner && event.account === account.id &&
      same(event, host) && detected <= time && time - detected < 300000, 'incident')
    const key = [account.provider, account.owner, host.region, host.id].join('/')
    requireValue(!state.holds.some(h => h.key === key &&
      (['stop', 'delete'].includes(h.action) && h.at >= detected ||
       h.once?.startsWith('recovery/') && time - h.at < 3600000)), 'duplicate')
    return 'recovery/' + event.incident
  }

  async function command(config, account, adapter, machines, body, policy) {
    const { action, id, region } = body
    const creating = action === 'create'
    const rule = (creating ? account.templates : account.hosts)?.find(h => same(h, body))
    const machine = creating ? null : machines.find(m => same(m, body))
    requireValue(rule && adapter.capabilities.includes(action) && (creating
      ? rule.allowCreate === true : machine && permitted(account, machine).includes(action)), 'denied')
    if (policy?.scheduledHost) requireValue(isDeepStrictEqual(policy.scheduledHost, rule), 'denied')
    if (!policy) {
      requireValue(body.confirm === [account.provider, account.owner, account.id, region, id, action].join('/'), 'confirm')
    }
    const key = [account.provider, account.owner, region, id].join('/')
    const charged = ['create', 'start', 'restart'].includes(action)
    const cost = quote(machine, rule, now())
    if (charged) {
      requireValue(Number.isInteger(account.maxRunning) && account.maxRunning > 0, 'quota')
      const live = machines.filter(m => !['stopped', 'TERMINATED', 'EXITED'].includes(m.status))
      const pending = state.holds.filter(h => h.account === account.id && ['create', 'start'].includes(h.action) &&
        (h.pending || (now() - h.at < 120000 && !live.some(m => m.id === h.resultId))))
      if (action !== 'restart') requireValue(live.length + pending.length < account.maxRunning, 'quota')
      if (account.provider === 'runpod') {
        const q = await adapter.quota()
        requireValue(q.current != null && (q.limit == null || q.current + cost.hourly <= q.limit), 'quota')
      }
    }
    if (creating) {
      requireValue(!machines.some(m => rule.name && m.name === rule.name), 'duplicate')
      // Fail closed when enrolled running hosts cannot prove they are full.
      const pool = (account.hosts ?? []).filter(h => h.pool === rule.pool)
      for (const h of pool) {
        const m = machines.find(item => same(h, item))
        if (!m) throw new Failure('unavailable')
        if (m.actions.includes('start')) throw new Failure('use-existing')
        const health = await probe(h)
        requireValue(health.limit && health.playing + health.reserved >= health.limit, 'use-existing')
      }
    }
    const time = now()
    const previous = state.holds.filter(h => h.key === key)
    requireValue(!previous.some(h => h.pending || h.action === 'create' || time - h.at < 120000 ||
      (policy?.once && h.once === policy.once)), 'duplicate')
    // Do not drain a running machine if its restart is already unaffordable.
    if (['stop', 'restart'].includes(action)) {
      if (charged) admission(config, account, state, cost, time)
      await probe(rule, policy?.minIdle ?? 0)
    }
    // A provider listing, a quota request or a drain can outlive the owner's
    // grant. Re-read the private configuration after the last network await.
    // This covers scheduled, on-demand and manual writes as well as recovery.
    const current = validate(settings(), registry)
    const owner = current.accounts.find(a => a.id === account.id)
    requireValue(isDeepStrictEqual(owner, account), 'denied')
    const at = now()
    if (policy?.recovery) {
      requireValue(action === 'start' && ['stopped', 'TERMINATED', 'EXITED'].includes(machine.status) &&
        recovery(owner, rule, at) === policy.once, 'denied')
    }
    const amount = charged ? admission(current, owner, state, cost, at) : null
    const entry = { key, account: account.id, action, amount, scopes: budgetKeys(account),
      at, pending: true, requestId: randomUUID(), once: policy?.once }
    state.holds.push(entry)
    journal.save()
    // An ambiguous timeout stays pending until reconciled by the operator. Never retry writes.
    const result = await adapter.mutate(action, machine, creating ? rule : undefined, entry.requestId)
    entry.resultId = result.id
    entry.pending = false
    journal.save()
    return { accepted: true, ...result }
  }

  async function scale(config, account, adapter, machines, pool) {
    requireValue(typeof pool === 'string' && pool, 'denied')
    const enrolled = (account.hosts ?? []).filter(h => h.pool === pool)
    let wake
    for (const h of enrolled) {
      const m = machines.find(m => same(h, m))
      requireValue(m, 'identity')
      if (m.actions.includes('start')) {
        if (!wake && demandRule(h) && permitted(account, m).includes('start')) wake = h
        continue
      }
      const status = await probe(h)
      if (!status.draining && (status.unbounded || (status.limit && status.playing + status.reserved < status.limit))) {
        return { available: h.id }
      }
      requireValue(!status.draining && status.limit, 'unavailable')
    }
    const choice = wake ?? account.templates?.find(h => h.pool === pool && demandRule(h) && h.allowCreate)
    requireValue(choice, 'denied')
    return command(config, account, adapter, machines, { id: choice.id, region: choice.region,
      action: wake ? 'start' : 'create' }, { once: pool + '/' + Math.floor(now() / 120000) })
  }

  async function perform(body, policy) {
    const config = validate(structuredClone(settings()), registry)
    const { action } = body
    if (action === 'accounts') return { accounts: config.accounts.map(identity) }
    const account = config.accounts.find(a => a.id === body.account && a.owner === body.owner && a.provider === body.provider)
    requireValue(account, 'identity')
    if (action === 'limits') return limits(config, account, body)
    const key = account.provider + '/' + account.owner
    const write = writes.includes(action) || action === 'demand'
    if (write && locks.has(key)) throw new Failure('busy')
    if (write) locks.add(key)
    let adapter
    try {
      adapter = registry.get(account.provider)(account, credentials(account))
      await adapter.verify()
      if (['regions', 'types', 'quota', 'billing'].includes(action)) {
        requireValue(adapter.capabilities.includes(action), 'unsupported')
        return { data: await adapter[action](body.region), asOf: new Date(now()).toISOString() }
      }
      requireValue(action === 'list' || write)
      const machines = await adapter.list()
      if (action === 'demand') return await scale(config, account, adapter, machines, body.pool)
      if (write) return await command(config, account, adapter, machines, body, policy)
      const templates = adapter.capabilities.includes('create') ? account.templates ?? [] : []
      return { capabilities: adapter.capabilities, budgets: balances(config, account, state, now()),
        reserveHours: account.reserveHours,
        demandPools: [...new Set([...(account.hosts ?? []), ...templates].filter(demandRule).map(r => r.pool))],
        templates: templates.filter(r => r.allowCreate).map(r => ({
          installsRuntime: r.installsRuntime === true, id: r.id, region: r.region, name: r.name, cost: quote(null, r, now()), actions: ['create'] })),
        machines: machines.map(m => {
          const rule = account.hosts?.find(h => same(h, m))
          return { ...m, origin: rule?.origin, pool: rule?.pool, cost: quote(m, rule, now()), actions: permitted(account, m) }
        }) }
    } finally {
      if (write) locks.delete(key)
      adapter?.close?.()
    }
  }

  async function tick() {
    const config = validate(structuredClone(settings()), registry)
    const date = new Date(now()).toISOString()
    const utc = date.slice(11, 16)
    await Promise.allSettled(config.accounts.map(async account => {
      const hosts = (account.hosts ?? []).filter(h => h.automation === true)
      if (!hosts.length) return
      const base = { provider: account.provider, owner: account.owner, account: account.id }
      const { machines } = await perform({ ...base, action: 'list' })
      for (const host of hosts) {
        const machine = machines.find(m => same(m, host))
        if (!machine) continue
        const allowed = action => machine.actions.includes(action)
        const idle = Number.isSafeInteger(host.idleMinutes) && host.idleMinutes > 0
        const action = host.stopUTC !== utc && host.startUTC === utc && allowed('start') ? 'start'
          : allowed('stop') && (idle || host.stopUTC === utc) ? 'stop' : null
        if (!action && allowed('start') && host.autoRecover === true && host.stopUTC !== utc) {
          try {
            const once = recovery(account, host, now())
            await perform({ ...base, id: host.id, region: host.region, action: 'start' }, { once, recovery: true })
          } catch { /* Missing permission, stale event or budget holds leave the machine stopped. */ }
        }
        if (!action) continue
        const scheduled = action === 'start' || host.stopUTC === utc
        await perform({ ...base, id: host.id, region: host.region, action },
          { scheduledHost: host, ...(scheduled ? { once: date.slice(0, 10) + '/' + utc } : { minIdle: host.idleMinutes * 60 }) }).catch(() => {})
      }
    }))
  }
  return { execute: body => perform(body), tick }
}
