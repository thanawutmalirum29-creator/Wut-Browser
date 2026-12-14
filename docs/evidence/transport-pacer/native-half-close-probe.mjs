import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'

async function probe(preserve) {
  const trace = []
  const server = createServer({allowHalfOpen:true}, async socket => {
    for (const event of ['end','finish','close','error']) socket.on(event,value => trace.push({
      side:'server',event,value:String(value),destroyed:socket.destroyed,
      readableEnded:socket.readableEnded,writableEnded:socket.writableEnded }))
    const chunks = []
    const incoming = preserve ? socket.iterator({destroyOnReturn:false}) : socket
    for await (const chunk of incoming) chunks.push(chunk)
    trace.push({side:'server',phase:'after-iterator',length:Buffer.concat(chunks).length,
      destroyed:socket.destroyed,readableEnded:socket.readableEnded,writableEnded:socket.writableEnded})
    socket.end('reply',error => trace.push({side:'server',phase:'write-callback',error:error?.code ?? null}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const client = createConnection({host:'127.0.0.1',port:server.address().port,allowHalfOpen:true})
  client.on('error',() => {})
  client.end('request')
  const received = []
  for await (const chunk of client) received.push(chunk)
  await new Promise(resolve => setTimeout(resolve,20))
  await new Promise(resolve => server.close(resolve))
  return {preserve,received:Buffer.concat(received).toString(),trace}
}
const report = {node:process.version,scope:'Actual owned loopback TCP; no pacing or application code involved',
  cases:[await probe(false),await probe(true)]}
await writeFile(new URL('./native-half-close-probe.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))
