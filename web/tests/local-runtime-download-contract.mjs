import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { newRecord, responseMetadata } from '../experiments/download-manager/model.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..'),output=process.env.WUT_LOCAL_DOWNLOAD_HOST_EVIDENCE;
assert(output && isAbsolute(output));await mkdir(output,{recursive:false});
let assertions=0;const eq=(a,b,n)=>{assert.deepEqual(a,b,n);assertions++;};
const url='https://owned.example.test/local-runtime/0123456789abcdef01234567/wasi-packages/packages/hello-1.0.0.wutpkg.json',row=newRecord('1.0.0');
const response=(status,headers)=>({url,type:'basic',redirected:false,status,headers:new Headers({'Content-Type':'application/json',...headers}),body:{}});
for(const coding of ['br','gzip','deflate']){
  for(const length of [null,'315']){
    const headers={'Content-Encoding':coding,'ETag':'"strong-encoded-validator"',...(length===null?{}:{'Content-Length':length})};
    eq(responseMetadata(response(200,headers),row,url),{etag:null,remaining:647,rangeVerified:false},'full decoded '+coding+' cannot create a resume validator');
    let error;try{responseMetadata(response(206,{...headers,'Content-Range':'bytes 128-646/647'}),{...row,bytes:new Uint8Array(128),etag:'"same"'},url);}catch(e){error={message:e.message,restart:e.restartRequired};}
    eq(error,{message:'encoded-representation-unsupported',restart:true},'encoded tail always requires restart');
  }
}
for(const status of [206,404]){let message;try{responseMetadata(response(status,{'Content-Encoding':'br'}),row,url);}catch(e){message=e.message;}eq(message,'initial-response-rejected','encoded metadata never makes a non200 response complete');}
let partial;try{responseMetadata(response(200,{'Content-Length':'647'}),{...row,bytes:new Uint8Array(128),etag:'"same"'},url);}catch(e){partial={message:e.message,restart:e.restartRequired};}
eq(partial,{message:'range-ignored-restart-required',restart:true},'full cached200 is not resume');
let missing;try{responseMetadata(response(200,{}),row,url);}catch(e){missing=e.message;}eq(missing,'download-size-header-mismatch','identity response retains strict size header');
const paths=['tests/local-runtime-download-contract.mjs','experiments/download-manager/model.mjs'];
const hashes=Object.fromEntries(await Promise.all(paths.map(async p=>[p,createHash('sha256').update(await readFile(join(root,p))).digest('hex')])));
const report={schema:1,status:'passed',assertions,hashes,scope:'Explicit response-shape contract tests only. Native HTTP decoding/stream bounds/IDB and browser behavior are separate qualification gates.'};
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report,null,2));
