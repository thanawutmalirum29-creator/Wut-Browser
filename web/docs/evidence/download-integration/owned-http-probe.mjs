import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const prefix = 'https://wut-browser-web.pages.dev/local-runtime/62e7a3003097312cd1a949e0/wasi-packages/packages/';
const allowed = new Set(['hello-1.0.0.wutpkg.json', 'hello-2.0.0.wutpkg.json']);
const sha = b => createHash('sha256').update(b).digest('hex');
const headers = ['content-type','content-length','content-encoding','content-range','accept-ranges','etag','cache-control','vary','last-modified'];
const report = { schema:1, scope:'Five bounded GETs to already deployed owned Hello assets only. No browser/service-worker, game, mutation or resume-success claim.', started:new Date().toISOString(), harnessSha256:sha(await readFile(fileURLToPath(import.meta.url))), requests:[] };
async function get(name, file, requestHeaders = {}) {
  assert(allowed.has(file));
  const url = new URL(file, prefix); assert.equal(url.origin,'https://wut-browser-web.pages.dev');
  const response = await fetch(url, {method:'GET',credentials:'omit',redirect:'error',cache:'no-store',headers:requestHeaders,signal:AbortSignal.timeout(20000)});
  const reader = response.body.getReader(); const chunks=[];let count=0;
  try {for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;assert(count<=2048,'small owned response bounded');chunks.push(value);}}
  finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks), row={name,url:url.href,requestHeaders,status:response.status,headers:Object.fromEntries(headers.filter(n=>response.headers.has(n)).map(n=>[n,response.headers.get(n)])),decodedBytes:bytes.length,decodedSha256:sha(bytes)};
  report.requests.push(row);await writeFile(root+'/report.json',JSON.stringify(report,null,2)+'\n');return row;
}
await mkdir(root,{recursive:true});
try {
  const ordinary=await get('ordinary-full-v1','hello-1.0.0.wutpkg.json');
  await get('ordinary-full-v2','hello-2.0.0.wutpkg.json');
  const identity=await get('identity-full-v1','hello-1.0.0.wutpkg.json',{'Accept-Encoding':'identity'});
  const tag=identity.headers.etag;
  assert(typeof tag==='string','actual validator required before conditional probe');
  await get('range-matching-actual-etag-v1','hello-1.0.0.wutpkg.json',{'Accept-Encoding':'identity','Range':'bytes=128-','If-Range':tag});
  await get('range-mismatched-etag-v1','hello-1.0.0.wutpkg.json',{'Accept-Encoding':'identity','Range':'bytes=128-','If-Range':'"wut-owned-deliberately-nonmatching-validator"'});
  report.status='observed';
}catch(error){report.status='failed-probe';report.error=String(error);process.exitCode=1;}
finally{report.finished=new Date().toISOString();await writeFile(root+'/report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));}
