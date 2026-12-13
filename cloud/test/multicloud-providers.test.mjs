import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { providers } from '../controller/providers/index.mjs'
import { json } from '../controller/providers/http.mjs'

const token = randomBytes(32).toString('base64url')

test('EC2 validates STS owner, paginates and issues scoped SDK commands against a fixture', async () => {
  const calls = []
  const transport = async (region, cmd, write) => {
    assert.equal(region, 'us-east-1')
    const name = cmd.constructor.name
    if (write) { calls.push([name, cmd.input]); return { Instances: [{ InstanceId: 'new' }] } }
    if (name === 'GetCallerIdentityCommand') return { Account: '123456789012' }
    if (name === 'DescribeRegionsCommand') return { Regions: [{ RegionName: region }] }
    if (name === 'DescribeInstanceTypesCommand') return { InstanceTypes: [{ InstanceType: 'test',
      VCpuInfo: { DefaultVCpus: 4 }, MemoryInfo: { SizeInMiB: 2048 } }] }
    assert.equal(name, 'DescribeInstancesCommand')
    return { Reservations: [{ Instances: [{ InstanceId: cmd.input.NextToken ?? 'i-1',
      InstanceType: 'test', State: { Name: 'stopped' }, UserData: token }] }],
      NextToken: cmd.input.NextToken ? undefined : 'i-2' }
  }
  const aws = owner => providers.get('aws')({ owner, regions: ['us-east-1'] }, {
    accessKeyId: token, secretAccessKey: token
  }, transport)
  await assert.rejects(aws('000000000000').verify(), /identity/)
  const a = aws('123456789012')
  await a.verify()
  assert.deepEqual(await a.regions(), ['us-east-1'])
  const result = await a.list()
  assert.equal(result.length, 2)
  assert.equal(result[0].vcpu, 4)
  assert.ok(!JSON.stringify(result).includes(token))
  await a.mutate('start', result[1])
  assert.deepEqual(calls[0], ['StartInstancesCommand', { InstanceIds: ['i-2'] }])
  await a.mutate('create', null, { region: 'us-east-1', launchTemplateId: 'lt-123', version: 1 }, 'request')
  assert.equal(calls[1][1].MaxCount, 1)
  assert.equal(calls[1][1].ClientToken, 'request')
})

test('Compute Engine scopes queries and operations to configured project and zone', async () => {
  const calls = []
  const base = 'https://compute.googleapis.com/compute/v1/projects/demo'
  const zone = 'asia-southeast1-b'
  const gcp = providers.get('gcp')({ owner: 'demo', regions: [zone] }, { accessToken: token }, async (url, auth, opt) => {
    assert.equal(auth, token)
    assert.ok(url.startsWith(base))
    if (url === base) return { name: 'demo' }
    if (opt.method) { calls.push([url, opt]); return { name: 'job', targetId: '123' } }
    if (url.endsWith('/machineTypes/c2')) return { guestCpus: 8, memoryMb: 8192 }
    if (url.includes('/regions/')) return { quotas: [{ metric: 'CPUS', limit: 20, usage: 8 }] }
    return { items: [{ id: '123', name: 'one', machineType: 'zones/test/machineTypes/c2', status: 'RUNNING',
      metadata: { items: [{ value: token }] } }] }
  })
  await gcp.verify()
  const [machine] = await gcp.list()
  assert.equal(machine.vcpu, 8)
  assert.ok(!JSON.stringify(machine).includes(token))
  assert.equal((await gcp.quota(zone))[0].current, 8)
  await assert.rejects(gcp.types('not-enrolled'), /invalid/)
  await gcp.mutate('stop', machine, null, 'request')
  assert.equal(calls[0][0], base + '/zones/' + zone + '/instances/one/stop?requestId=request')
  assert.equal(calls[0][1].method, 'POST')
})

test('Runpod v2 maps CPU/GPU, proxy address, fresh TCP ports, billing and typed actions without disclosing Pod env', async () => {
  const calls = []
  const adapter = providers.get('runpod')({ owner: 'abc' }, { token }, async (url, auth, opts) => {
    const prefix = 'https://api.runpod.io/v2/'
    assert.equal(auth, token)
    assert.ok(url.startsWith(prefix))
    const path = url.slice(prefix.length)
    if (opts.method) { calls.push([path, opts]); return { id: 'pod1' } }
    if (path === 'account') return { id: 'abc', email: token }
    if (path === 'account/limits') return { spendRate: { current: 1, limit: 3 } }
    if (path === 'catalog/datacenters') return { dataCenters: [{ id: 'one' }] }
    if (path === 'catalog/cpus?include=AVAILABILITY&product=POD') return { cpus: [{ id: 'cpu', vcpu: { min: 2 } }] }
    if (path === 'catalog/gpus?include=AVAILABILITY&product=POD') return { gpus: [{ id: 'gpu', memory: 24, availability: 'LOW' }] }
    if (path === 'billing/pods') return { metadata: { query: {}, totals: { totalAmount: 5 } }, records: [] }
    if (path === 'pods') return { pods: [{ id: 'pod1', status: 'RUNNING', ports: ['3000/http'], cost: 0.25,
      runtime: { ports: [{ type: 'tcp', public: 45001, private: 22 }] }, env: { SECRET: token }, dataCenterId: 'one',
      gpu: { id: 'GPU', memory: 64, vcpuCount: 8 }, actions: ['stop', 'terminate'] }],
      pagination: { hasNextPage: true, nextCursor: 'abc/def' } }
    assert.equal(path, 'pods?cursor=abc%2Fdef')
    return { pods: [{ id: 'cpu', cpu: { vcpuCount: 4 }, status: 'EXITED', actions: ['start', 'terminate'] }] }
  })
  await adapter.verify()
  const result = await adapter.list()
  assert.ok(!JSON.stringify(result).includes(token))
  assert.equal(result[0].http[0], 'https://pod1-3000.proxy.runpod.net')
  assert.equal(result[0].tcp[0].public, 45001)
  assert.equal(result[0].ramGB, 64)
  assert.deepEqual(result[0].actions, ['stop'])
  assert.equal(result[1].vcpu, 4)
  assert.deepEqual(result[1].actions, ['start', 'delete'])
  assert.equal((await adapter.quota()).limit, 3)
  assert.equal((await adapter.types())[0].vramGB, 24)
  assert.equal((await adapter.billing()).total, 5)
  await adapter.mutate('stop', result[0])
  assert.deepEqual(calls[0], ['pods/pod1/action', { method: 'POST', body: { action: 'stop' } }])
  await adapter.mutate('create', null, { name: 'test', templateId: 'tpl', cpu: { id: 'cpu', vcpuCount: 4 }, region: 'one' })
  assert.deepEqual(calls[1][1].body.dataCenterIds, ['one'])
  await assert.rejects(adapter.mutate('create', null, { name: 'test', templateId: 'tpl', cpu: {}, mounts: { persistent: {} } }))
})

test('DigitalOcean is read-only and does not follow upstream next links', async () => {
  const adapter = providers.get('digitalocean')({ owner: 'me' }, { token }, async url => {
    assert.ok(url.startsWith('https://api.digitalocean.com/v2/'))
    if (url.endsWith('account')) return { account: { uuid: 'me' } }
    if (url.endsWith('page=1')) return { droplets: [], links: { pages: { next: 'http://localhost/' } } }
    return { droplets: [{ id: 42, region: { slug: 'sgp1' }, size: { price_hourly: 0.4 } }] }
  })
  await adapter.verify()
  assert.equal((await adapter.list())[0].hourly, 0.4)
  assert.equal(adapter.mutate, undefined)
})

test('bounded Retry-After for reads, no replay of mutation or upstream error body', async () => {
  let calls = 0
  const sleeps = []
  const options = { sleep: ms => sleeps.push(ms), fetcher: async () => {
    calls++
    return new Response(token, { status: 429, headers: { 'Retry-After': '1' } })
  } }
  await assert.rejects(json('fixture', token, options), /^Error: rate$/)
  assert.equal(calls, 3)
  assert.deepEqual(sleeps, [1000, 1000])
  await assert.rejects(json('fixture', token, { ...options, method: 'POST' }), /^Error: rate$/)
  assert.equal(calls, 4)
})
