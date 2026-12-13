import { aws } from './aws.mjs'
import { gcp } from './gcp.mjs'
import { runpod } from './runpod.mjs'
import { digitalocean } from './digitalocean.mjs'

// The only registration point for trusted, server-installed native adapters.
// A provider label received in an update cannot load a module or change an API URL.
export const providers = new Map(Object.entries({ aws, gcp, runpod, digitalocean }))
