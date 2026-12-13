'use strict'
// Shared by the packaged receiver and HTTPS player. These are installation
// options, never assertions about the capabilities or free tier of an account.
const cloudProviders = [
  ['AWS EC2', 'VM', 'aws.amazon.com/ec2', 'docs.aws.amazon.com/ec2', 'aws'],
  ['Google Compute Engine', 'VM', 'cloud.google.com/compute', 'cloud.google.com/compute/docs/reference/rest/v1', 'gcp'],
  ['Runpod', 'GPU / CPU', 'runpod.io', 'docs.runpod.io/api-reference-v2/overview', 'runpod'],
  ['DigitalOcean', 'VPS', 'digitalocean.com', 'docs.digitalocean.com/reference/api', 'digitalocean'],
  ['Azure', 'VM', 'azure.microsoft.com', 'learn.microsoft.com/rest/api/compute'],
  ['Oracle Cloud', 'VM', 'oracle.com/cloud', 'docs.oracle.com/iaas/api'],
  ['Alibaba Cloud', 'VM', 'alibabacloud.com'], ['Tencent Cloud', 'VM', 'tencentcloud.com'],
  ['Huawei Cloud', 'VM', 'huaweicloud.com'], ['IBM Cloud', 'VM', 'ibm.com/cloud'],
  ['Vast.ai', 'GPU', 'vast.ai', 'docs.vast.ai'], ['Lambda Cloud', 'GPU', 'lambda.ai'],
  ['CoreWeave', 'GPU', 'coreweave.com'], ['Paperspace', 'GPU', 'paperspace.com'],
  ['TensorDock', 'GPU', 'tensordock.com'], ['CUDO Compute', 'GPU', 'cudocompute.com'],
  ['Scaleway', 'GPU', 'scaleway.com'], ['Vultr', 'VPS', 'vultr.com'], ['Hetzner', 'VPS', 'hetzner.com'],
  ['Akamai / Linode', 'VPS', 'linode.com'], ['OVHcloud', 'VPS', 'ovhcloud.com'],
  ['Contabo', 'VPS', 'contabo.com'], ['UpCloud', 'VPS', 'upcloud.com'], ['Kamatera', 'VPS', 'kamatera.com'],
  ['AWS Lightsail', 'VPS', 'aws.amazon.com/lightsail'],
  ...['Docker', 'Docker Compose', 'Kubernetes', 'ECS', 'GKE', 'AKS'].map(name => [name, 'Container']),
  ...['Personal', 'Home Server', 'Linux', 'WSL2', 'NAS', 'Bare Metal', 'Private Cloud', 'Custom HTTPS'].map(name => [name, 'Manual'])
]

function playerUpdate(data) {
  const u = data?.update
  if (u?.schema !== 1 || !Number.isSafeInteger(u.revision) || u.revision < 0 ||
      !Array.isArray(u.providers) || !u.providers.every(v => typeof v === 'string' && v.length <= 80) ||
      typeof u.notice !== 'string' || u.notice.length > 240 ||
      !['battery', 'balanced', 'auto', 'performance'].includes(u.mode)) return null
  return { revision: u.revision, notice: u.notice, providers: u.providers, mode: u.mode, stale: u.stale === true }
}

function rankHosts(hosts, { game, mode, pool, manual, height, fps }, now = Date.now()) {
  const scores = []
  for (const host of hosts) {
    const h = host.health
    const age = now - host.checked + h?.ageMs
    if (pool && host.pool !== pool || mode === 'manual' && host.origin !== manual ||
        !h?.ready || !Number.isFinite(age) || age < 0 || age > 15000 || h.draining || h.serverId !== host.origin ||
        !h.games.some(g => g.id === game) || h.maxHeight < height || h.maxFps < fps ||
        !Number.isSafeInteger(h.limit) || !(h.limit > h.playing + h.reserved)) continue
    const m = h.machine
    if (!(m?.freeMiB > 0 && m.cores > 0) || m.cpuPercent >= 100) continue
    const price = host.cost
    const priced = Number.isFinite(price?.hourly) && price.hourly >= 0 &&
      now >= Date.parse(price.asOf) && now - Date.parse(price.asOf) <= 900000
    const streams = h.running.map(s => s.stream).filter(Boolean)
    const gpuUsed = h.running.some(s => s.game === game && s.stream?.gpuActive === true)
    const gpu = gpuUsed ? m.gpus?.[0] : null
    const encode = streams.map(s => s.encodeMs).filter(Number.isFinite)
    const link = streams.map(s => s.bandwidthKbps).filter(Number.isFinite)
    const bandwidth = link.length ? Math.min(...link) : null
    const network = Math.min(1, (host.rtt ?? host.ping) / 300) + Math.min(1, (host.loss ?? 0) / 10) +
      (bandwidth == null ? 0 : Math.max(0, 1 - bandwidth / (height >= 720 ? 3000 : 800)))
    const load = (h.playing + h.reserved) / h.limit
    const cpu = m.cores * (1 - (m.cpuPercent ?? 50) / 100)
    const memory = Math.min(1, m.freeMiB / 4096)
    const render = (gpu?.load ?? 0) / 100 + (gpu?.encoding ?? 0) / 100 +
      (gpu?.totalMiB && gpu.freeMiB != null ? 1 - gpu.freeMiB / gpu.totalMiB : 0)
    const quality = (encode.length ? Math.max(...encode) * (fps || 30) / 1000 : 0)
    const performance = Math.log2(1 + cpu) + memory - load * 2 - quality - render
    const cost = priced ? Math.log2(1 + price.hourly) : 1
    if (priced && price.hourly > 0 && price.remainingUSD != null && price.remainingUSD <= 0) continue
    const budgetPressure = priced && price.remainingUSD > 0 ? Math.min(2, price.hourly / price.remainingUSD) : 0
    const auto = performance - network * 2 - cost - budgetPressure
    const score = {
      auto, performance, latency: -(host.rtt ?? host.ping), economy: priced ? -price.hourly : -Infinity,
      free: auto, gpu: auto, cpu, manual: 0
    }[mode]
    const priority = mode === 'free' ? priced && price.verifiedFree === true && price.hourly === 0 :
      mode === 'gpu' ? gpuUsed : false
    scores.push({ host, priority: Number(priority), score, auto })
  }
  return scores.sort((a, b) => b.priority - a.priority || b.score - a.score || b.auto - a.auto).map(r => r.host)
}
