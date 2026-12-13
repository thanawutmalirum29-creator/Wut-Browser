// Installation suggestions from the authenticated server. No vendor code,
// credentials, URLs for remote execution or access capabilities are implied.
export const providerCatalog = [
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
