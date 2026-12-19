import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'

const assets = new Map(['index.html','probe.js','sw.js','worker.js'].map(file =>
  ['/'+file, readFileSync(new URL(file,import.meta.url))]))
export async function start() {
  const accounts = new Map()
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    const path = req.url.split('?')[0]
    const token = req.headers.cookie?.match(/(?:^|; )owned=([^;]+)/)?.[1]
    if (req.headers.host !== '127.0.0.1:'+server.address().port) { res.writeHead(403).end(); return }
    if (req.method === 'POST') {
      if (req.headers.origin !== 'http://'+req.headers.host) { res.writeHead(403).end(); return }
      let body = ''
      for await (const chunk of req) { body += chunk; if (body.length > 64) { res.writeHead(400).end(); return } }
      if (path === '/login' && /^[a-z0-9-]{1,64}$/.test(body)) {
        const key = randomUUID()
        accounts.set(key,body)
        res.setHeader('Set-Cookie','owned='+key+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=600')
      } else if (path === '/logout') {
        accounts.delete(token)
        res.setHeader('Set-Cookie','owned=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
      } else { res.writeHead(400).end(); return }
      res.end('ok')
    } else if (path === '/me') res.end(accounts.get(token) ?? '')
    else if (path === '/http-cache') {
      res.setHeader('Cache-Control','private, max-age=600')
      res.end(randomUUID())
    } else if (path === '/popup') {
      res.setHeader('Content-Type','text/html')
      res.end('<script>if(opener)opener.postMessage("owned-return",location.origin); close()</script>')
    } else {
      const file = path === '/' ? '/index.html' : path
      if (!assets.has(file)) { res.writeHead(404).end(); return }
      res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'text/html')
      res.end(assets.get(file))
    }
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  return {origin:'http://127.0.0.1:'+server.address().port, close() {server.close(); server.closeAllConnections()}}
}
