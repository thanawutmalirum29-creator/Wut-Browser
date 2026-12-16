// Only the new workers.dev service. Never update an existing Pages project,
// a DNS zone, a Worker route, the production archive or a signing key.
import { appendFile } from 'node:fs/promises'
const { CLOUDFLARE_API_TOKEN:token, GITHUB_ENV } = process.env
if (!token || !GITHUB_ENV) throw Error('GitHub needs the Cloudflare Workers deployment credential for the separate service')
const headers = {Authorization:'Bearer '+token}
const api = async path=>{
  const response = await fetch('https://api.cloudflare.com/client/v4/'+path,{headers,redirect:'error'})
  if (!response.ok) throw Error('Cloudflare account operation failed (HTTP '+response.status+')')
  const value = await response.json()
  if (!value.success) throw Error('Cloudflare did not approve the operation')
  return value.result
}
let account = process.env.CLOUDFLARE_ACCOUNT_ID
if (!account) {
  const accounts = await api('accounts')
  if (accounts.length !== 1) throw Error('Select the Cloudflare account with CLOUDFLARE_ACCOUNT_ID')
  account = accounts[0]?.id
}
if (!/^[a-f0-9]{32}$/.test(account)) throw Error('Invalid account selection')
const base = 'accounts/'+account+'/workers/'
const {subdomain} = await api(base+'subdomain')
if (!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(subdomain)) throw Error('Enable the workers.dev subdomain on the selected account')
const name = 'wut-scan-qr'
const scripts = await api(base+'scripts')
if (scripts.some(row=>row.id===name)) throw Error('Worker already exists. No existing service will be overwritten.')
const endpoint = 'https://'+name+'.'+subdomain+'.workers.dev'
await appendFile(GITHUB_ENV,'WUT_SCAN_ORIGIN='+endpoint+'\nCLOUDFLARE_ACCOUNT_ID='+account+'\n')
