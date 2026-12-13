import { finite, json, pages, requireValue } from './http.mjs'

export function digitalocean(account, credentials, request = json) {
  requireValue(account.owner && credentials.token)
  const call = path => request('https://api.digitalocean.com/v2/' + path, credentials.token)
  // Only follow page numbers. A provider-supplied next URL never receives a token.
  const all = path => pages(async (page = '1') => {
    const data = await call(path + '?per_page=200&page=' + page)
    return { items: data[path], next: data.links?.pages?.next ? String(Number(page) + 1) : null }
  })
  const spec = d => ({ vcpu: d.vcpus, ramMiB: d.memory, hourly: finite(d.size?.price_hourly ?? d.price_hourly) })
  return {
    capabilities: ['identity', 'instances', 'regions', 'types', 'prices', 'quota'],
    async verify() { requireValue((await call('account')).account.uuid === account.owner, 'identity') },
    async quota() { return { limit: (await call('account')).account.droplet_limit, unit: 'Droplets' } },
    async regions() { return (await all('regions')).filter(r => r.available).map(r => r.slug) },
    async types() { return (await all('sizes')).map(s => ({ id: s.slug, ...spec(s), regions: s.regions })) },
    async list() {
      return (await all('droplets')).map(d => ({ id: String(d.id), name: d.name, region: d.region.slug,
        type: d.size_slug, status: d.status, ...spec(d), actions: [] }))
    }
  }
}
