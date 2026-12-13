import { createSign } from 'node:crypto'
import { actions, json, pages, requireValue, segment } from './http.mjs'

const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url')
async function bearer(credentials, request) {
  if (credentials.accessToken) return credentials.accessToken
  const { client_email, private_key } = credentials
  requireValue(client_email && private_key)
  const aud = 'https://oauth2.googleapis.com/token'
  const iat = Math.floor(Date.now() / 1000)
  const payload = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    iss: client_email, scope: 'https://www.googleapis.com/auth/compute', aud, iat, exp: iat + 3600
  })
  const signature = createSign('RSA-SHA256').update(payload).sign(private_key, 'base64url')
  const result = await request(aud, null, { method: 'POST', body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: payload + '.' + signature
  }) })
  return requireValue(result.access_token)
}
const nameOf = url => url?.split('/').pop()
const shape = t => ({ vcpu: t?.guestCpus, ramMiB: t?.memoryMb,
  gpu: t?.accelerators?.map(g => g.guestAcceleratorType).join(', ') })

export function gcp(account, credentials, request = json) {
  const zones = account.regions
  requireValue(zones?.length && zones.every(z => /^[a-z]+-[a-z]+\d+-[a-z]$/.test(z)))
  const root = 'https://compute.googleapis.com/compute/v1/projects/' + segment(account.owner)
  let token
  const call = (path, method, body) => request(root + path, token, { method, body })
  const list = path => pages(async cursor => {
    const data = await call(path + (cursor ? '?pageToken=' + encodeURIComponent(cursor) : ''))
    return { items: data.items ?? [], next: data.nextPageToken }
  })
  const zonePath = zone => '/zones/' + segment(zone)
  return {
    capabilities: ['identity', 'instances', 'regions', 'types', 'quota', 'create', 'start', 'stop', 'restart', 'delete'],
    async verify() {
      token = await bearer(credentials, request)
      requireValue((await call('')).name === account.owner, 'identity')
    },
    async regions() { return (await list('/zones')).filter(z => z.status === 'UP').map(z => z.name) },
    async quota(region) {
      requireValue(zones.includes(region))
      return (await call('/regions/' + segment(region.slice(0, -2)))).quotas
        .map(q => ({ metric: q.metric, limit: q.limit, current: q.usage }))
    },
    async types(zone) {
      requireValue(zones.includes(zone))
      const [types, accelerators] = await Promise.all([list(zonePath(zone) + '/machineTypes'),
        list(zonePath(zone) + '/acceleratorTypes').catch(() => [])])
      return [...types.map(t => ({ id: t.name, ...shape(t) })),
        ...accelerators.map(a => ({ id: a.name, accelerator: a.description, max: a.maximumCardsPerInstance }))]
    },
    async list() {
      return (await Promise.all(zones.map(async region => {
        const machines = await list(zonePath(region) + '/instances')
        const specs = new Map()
        for (const type of new Set(machines.map(i => nameOf(i.machineType)))) {
          specs.set(type, await call(zonePath(region) + '/machineTypes/' + segment(type)).catch(() => null))
        }
        return machines.map(i => {
          const type = nameOf(i.machineType)
          const spec = shape(specs.get(type))
          return { ...spec, id: i.id, name: i.name, type, region, status: i.status,
            gpu: i.guestAccelerators?.map(g => nameOf(g.acceleratorType)).join(', ') || spec.gpu,
            spot: i.scheduling?.provisioningModel === 'SPOT', preemptible: i.scheduling?.preemptible,
            actions: actions(i.status === 'RUNNING', i.status === 'TERMINATED') }
        })
      }))).flat()
    },
    async mutate(action, machine, template, requestId) {
      let result
      if (action === 'create') {
        const { name, region, instanceTemplate } = template
        requireValue(zones.includes(region))
        const source = root + '/global/instanceTemplates/' + segment(instanceTemplate)
        result = await call(zonePath(region) + '/instances?requestId=' + requestId +
          '&sourceInstanceTemplate=' + encodeURIComponent(source), 'POST', { name: segment(name) })
      } else {
        const path = zonePath(machine.region) + '/instances/' + segment(machine.name)
        const suffix = action === 'delete' ? '' : '/' + (action === 'restart' ? 'reset' : action)
        result = await call(path + suffix + '?requestId=' + requestId, action === 'delete' ? 'DELETE' : 'POST')
      }
      requireValue(!result.error && result.name, 'operation')
      return { id: result.targetId ?? machine?.id, operation: result.name }
    }
  }
}
