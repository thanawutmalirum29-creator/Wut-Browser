import { finite, json, pages, requireValue, segment } from './http.mjs'

export function runpod(account, credentials, request = json) {
  const call = (path, method, body) => request('https://api.runpod.io/v2/' + path, credentials.token, { method, body })
  const catalog = name => call('catalog/' + name + '?include=AVAILABILITY&product=POD')
  requireValue(credentials.token && account.owner)
  return {
    capabilities: ['identity', 'instances', 'regions', 'types', 'availability', 'prices', 'quota', 'billing',
      'create', 'start', 'stop', 'restart', 'delete'],
    async verify() { requireValue((await call('account')).id === account.owner, 'identity') },
    async list() {
      return pages(async cursor => {
        const data = await call('pods' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''))
        requireValue(!data.pagination?.hasNextPage || data.pagination.nextCursor, 'pagination')
        return { next: data.pagination?.nextCursor, items: data.pods.map(p => {
          const cpu = p.cpu ?? p.gpu
          const ports = (p.ports ?? []).filter(v => /^\d+\/http$/.test(v)).map(v => Number(v.split('/')[0]))
          const tcp = (p.runtime?.ports ?? []).filter(r => r.type?.toLowerCase() === 'tcp')
            .map(r => ({ ip: r.ip, public: r.public, private: r.private }))
          return { id: p.id, region: p.dataCenterId, name: p.name, status: p.status, hourly: finite(p.cost),
            vcpu: cpu?.vcpuCount, ramGB: cpu?.memory, gpu: p.gpu?.id, count: p.gpu?.count,
            http: ports.map(port => 'https://' + segment(p.id) + '-' + port + '.proxy.runpod.net'), tcp,
            actions: p.locked ? [] : (p.actions ?? []).map(a => a === 'terminate' ? 'delete' : a)
              .filter(a => p.status === 'EXITED' ? ['start', 'delete'].includes(a) :
                p.status === 'RUNNING' && ['stop', 'restart'].includes(a)) }
        }) }
      })
    },
    async regions() { return (await call('catalog/datacenters')).dataCenters.map(d => d.id) },
    async types() {
      const [gpu, cpu] = await Promise.all([catalog('gpus'), catalog('cpus')])
      const stock = type => ({ id: type.id, availability: type.availability,
        locations: type.dataCenters?.map(d => ({ region: d.id, availability: d.availability })) })
      return [...gpu.gpus.map(g => ({ ...stock(g), gpu: g.name, vramGB: g.memory,
        secureUSD: finite(g.price?.secure), communityUSD: finite(g.price?.community) })),
      ...cpu.cpus.map(c => ({ ...stock(c), cpu: c.name, min: c.vcpu?.min, max: c.vcpu?.max,
        ramGBPerVcpu: c.ramGbPerVcpu, usdPerVcpu: finite(c.price?.securePerVcpu) }))]
    },
    async quota() {
      const { spendRate } = await call('account/limits')
      return { limit: finite(spendRate.limit), current: finite(spendRate.current), unit: 'USD/h' }
    },
    async billing() {
      const { metadata, records } = await call('billing/pods')
      return { from: metadata.query.startTime, to: metadata.query.endTime, currency: 'USD',
        total: finite(metadata.totals.totalAmount), records: records.map(r => ({
          id: r.podId, from: r.startTime, to: r.endTime, total: finite(r.totalAmount),
          storage: finite(r.diskAmount), cpu: finite(r.cpuAmount), gpu: finite(r.gpuAmount)
        })) }
    },
    async mutate(action, machine, template) {
      if (action === 'create') {
        const { name, templateId, gpu, cpu, disk, mounts, cloud, region } = template
        requireValue(name && templateId && !!cpu !== !!gpu && !(cpu && mounts?.persistent))
        const pod = await call('pods', 'POST', { name, templateId, gpu, cpu, disk, mounts, cloud, dataCenterIds: [region] })
        return { id: requireValue(pod.id) }
      }
      const path = 'pods/' + segment(machine.id)
      if (action === 'delete') await call(path, 'DELETE')
      else await call(path + '/action', 'POST', { action })
      return { id: machine.id }
    }
  }
}
