import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { brotliCompressSync, gzipSync, deflateSync, createGzip, constants } from 'node:zlib';
import { hash } from './local-runtime-support.mjs';

// Actual bounded HTTP encoders and streams for two owned catalog files. No
// browser Fetch/Response/IDB values are replaced by fabricated successful data.
export async function downloadOrigin(initial) {
  let build = initial, downloadFailure = null;
  const queue = [], requests = [], faults = [], sockets = new Set();
  const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml' };
  const server = createServer(async (req, res) => {
    const serving = build, url = new URL(req.url, 'http://127.0.0.1');
    const event = { sequence:requests.length+1,path:url.pathname,method:req.method,range:req.headers.range??null,ifRange:req.headers['if-range']??null,build:serving.manifest.build,status:null,mode:null,closed:false,
      requestedAt:new Date().toISOString(),requestAtMs:performance.now(),nativeHeaders:Object.fromEntries(['service-worker','sec-fetch-dest','sec-fetch-mode','sec-fetch-site','referer'].map(name=>[name,req.headers[name]??null])) };
    requests.push(event); res.once('close',()=>{event.closed=true;});
    for (const rule of serving.rules) if (rule.path.endsWith('*') ? url.pathname.startsWith(rule.path.slice(0,-1)) : rule.path===url.pathname) for (const [name,value] of Object.entries(rule.headers)) res.setHeader(name,value);
    if (req.method!=='GET' || url.search) { res.writeHead(404).end(); return; }
    const file = url.pathname==='/' ? 'index.html' : url.pathname.endsWith('/') ? url.pathname.slice(1)+'index.html' : url.pathname.slice(1);
    if (!serving.files.some(entry=>entry.path===file)) { event.status=404;res.writeHead(404).end();return; }
    if (url.pathname === downloadFailure) {
      downloadFailure = null; event.status = 503; event.mode = 'owned-initial-download-http503'; faults.push(event);
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><html><title>Owned initial Download HTTP 503 fixture</title><body><h1>Owned unavailable response</h1></body></html>'); return;
    }
    try {
      const source = await readFile(join(serving.snapshot,file));
      res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream');
      if (file==='sw.js') {event.servedBytes=source.length;event.servedSha256=hash(source);event.servedContentType=res.getHeader('Content-Type');}
      const packageFile = /^local-runtime\/[a-f0-9]{24}\/wasi-packages\/packages\/hello-(?:1|2)\.0\.0\.wutpkg\.json$/.test(file);
      if (!packageFile) {event.status=200;res.setHeader('Content-Length',source.length);res.end(source);return;}
      const mode=queue.shift()??'br',tag='"owned-'+hash(source)+'"';event.mode=mode;event.catalogBytes=source.length;event.catalogSha256=hash(source);
      let body=Buffer.from(source),coding=mode.startsWith('identity')?null:mode.split('-')[0];
      if (mode.endsWith('-overflow')) body=Buffer.concat([body,Buffer.from('!')]);
      if (mode.endsWith('-short')) body=body.subarray(0,-1);
      if (mode.endsWith('-corrupt')) body[body.indexOf(10)]=32;
      event.decodedFixtureBytes=body.length;event.decodedFixtureSha256=hash(body);
      let offset=0;event.status=200;
      if (mode==='identity-range' && req.headers.range && req.headers['if-range']===tag) {
        const match=/^bytes=(0|[1-9][0-9]*)-$/.exec(req.headers.range);
        assert(match && Number(match[1])<source.length);offset=Number(match[1]);event.status=206;
        res.setHeader('Content-Range',`bytes ${offset}-${source.length-1}/${source.length}`);body=body.subarray(offset);
      }
      res.setHeader('ETag',coding ? 'W/'+tag : tag);res.setHeader('Cache-Control','no-store');event.etag=res.getHeader('ETag');event.contentRange=res.getHeader('Content-Range')??null;
      if (coding) res.setHeader('Content-Encoding',coding);
      event.contentEncoding=coding;
      if (mode==='identity-hold') {
        res.setHeader('Content-Length',body.length);res.writeHead(200);res.flushHeaders();res.write(body.subarray(0,128));event.writtenPrefixBytes=128;return;
      }
      if (mode==='gzip-hold') {
        res.writeHead(200);res.flushHeaders();
        const stream=createGzip();res.once('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
        stream.write(body.subarray(0,128));stream.flush(constants.Z_SYNC_FLUSH,()=>{event.flushedDecodedPrefixBytes=128;});return;
      }
      const encoded=coding==='br'?brotliCompressSync(body):coding==='gzip'?gzipSync(body):coding==='deflate'?deflateSync(body):body;
      event.encodedFixtureBytes=encoded.length;event.encodedFixtureSha256=hash(encoded);
      // Like the observed encoded Pages response, encoded responses may omit
      // Content-Length. Identity tails retain an exact length and validator.
      if (!coding) res.setHeader('Content-Length',encoded.length);
      res.writeHead(event.status);res.end(encoded);
    } catch (error) {event.serverError=String(error);res.destroy(error);}
  });
  server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));const port=server.address().port;
  return {origin:'http://127.0.0.1:'+port,requests,faults,
    setBuild(next){assert.equal(queue.length,0,'no queued response crosses build update');assert.equal(downloadFailure,null,'armed fault cannot cross build update');build=next;},
    failDownloadOnce(path){assert.match(path,/^\/local-runtime\/[a-f0-9]{24}\/download-manager\/$/);assert.equal(downloadFailure,null,'previous actual HTTP fault consumed');downloadFailure=path;},
    next(mode){assert(['br','gzip','deflate','br-overflow','gzip-short','deflate-corrupt','identity-hold','identity-range','gzip-hold'].includes(mode));assert.equal(queue.length,0,'prior explicit response consumed');queue.push(mode);},
    get queued(){return queue.length;},get listening(){return server.listening;},
    async stop(){if(server.listening)await new Promise(done=>{server.close(done);for(const socket of sockets)socket.destroy();});},
    async start(){if(!server.listening)await new Promise(done=>server.listen(port,'127.0.0.1',done));}
  };
}
