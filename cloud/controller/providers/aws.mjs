import { EC2Client, DescribeInstancesCommand, DescribeInstanceTypesCommand, DescribeRegionsCommand,
  StartInstancesCommand, StopInstancesCommand, RebootInstancesCommand, TerminateInstancesCommand,
  RunInstancesCommand } from '@aws-sdk/client-ec2'
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts'
import { actions, pages, requireValue } from './http.mjs'

const shape = type => ({
  id: type.InstanceType, vcpu: type.VCpuInfo?.DefaultVCpus,
  ramMiB: type.MemoryInfo?.SizeInMiB, gpu: type.GpuInfo?.Gpus?.map(g => g.Name).join(', '),
  vramMiB: type.GpuInfo?.TotalGpuMemoryInMiB
})

export function aws(account, credentials, transport) {
  requireValue(credentials.accessKeyId && credentials.secretAccessKey && /^\d{12}$/.test(account.owner))
  const clients = new Map()
  const send = transport ?? (async (region, command, write = false) => {
    const sts = command instanceof GetCallerIdentityCommand
    const key = [region, sts, write].join('/')
    if (!clients.has(key)) {
      const Client = sts ? STSClient : EC2Client
      const suffix = region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com'
      clients.set(key, new Client({
        credentials, region, maxAttempts: write ? 1 : 3, retryMode: 'standard',
        endpoint: 'https://' + (sts ? 'sts' : 'ec2') + '.' + region + '.' + suffix
      }))
    }
    return clients.get(key).send(command, { abortSignal: AbortSignal.timeout(10000) })
  })
  const regions = account.regions
  requireValue(regions?.length && regions.every(r => /^[a-z]{2}(-[a-z]+)+-\d+$/.test(r)))
  const types = (region, names) => pages(async NextToken => {
    const response = await send(region, new DescribeInstanceTypesCommand({ NextToken, InstanceTypes: names }))
    return { next: response.NextToken, items: response.InstanceTypes.map(shape) }
  })
  return {
    capabilities: ['identity', 'instances', 'regions', 'types', 'create', 'start', 'stop', 'restart', 'delete'],
    close() { for (const client of clients.values()) client.destroy() },
    async verify() {
      const identity = await send(regions[0], new GetCallerIdentityCommand({}))
      requireValue(identity.Account === account.owner, 'identity')
    },
    async regions() {
      return (await send(regions[0], new DescribeRegionsCommand({}))).Regions.map(r => r.RegionName)
    },
    types(region) { requireValue(regions.includes(region)); return types(region) },
    async list() {
      return (await Promise.all(regions.map(async region => {
        const instances = await pages(async NextToken => {
          const response = await send(region, new DescribeInstancesCommand({ NextToken }))
          return { next: response.NextToken, items: response.Reservations.flatMap(r => r.Instances) }
        })
        const names = [...new Set(instances.map(i => i.InstanceType))]
        const specs = new Map()
        while (names.length) {
          for (const spec of await types(region, names.splice(0, 100)).catch(() => [])) specs.set(spec.id, spec)
        }
        return instances.filter(i => i.State.Name !== 'terminated').map(i => ({
          ...specs.get(i.InstanceType), region, id: i.InstanceId, type: i.InstanceType,
          name: i.Tags?.find(t => t.Key === 'Name')?.Value, status: i.State.Name,
          spot: i.InstanceLifecycle === 'spot', zone: i.Placement?.AvailabilityZone,
          actions: actions(i.State.Name === 'running', i.State.Name === 'stopped')
        }))
      }))).flat()
    },
    async mutate(action, machine, template, requestId) {
      if (action === 'create') {
        const { region, launchTemplateId, version } = template
        requireValue(regions.includes(region) && /^lt-[a-f0-9]+$/.test(launchTemplateId) && /^[1-9]\d*$/.test(version))
        const data = await send(region, new RunInstancesCommand({ MinCount: 1, MaxCount: 1, ClientToken: requestId,
          LaunchTemplate: { LaunchTemplateId: launchTemplateId, Version: String(version) } }), true)
        return { id: requireValue(data.Instances[0].InstanceId) }
      }
      const Command = { start: StartInstancesCommand, stop: StopInstancesCommand,
        restart: RebootInstancesCommand, delete: TerminateInstancesCommand }[action]
      await send(machine.region, new Command({ InstanceIds: [machine.id] }), true)
      return { id: machine.id }
    }
  }
}
