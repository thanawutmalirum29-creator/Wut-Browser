/** Reproducible, dependency-free encoder for the small Wut-owned arithmetic module.
 * This is not a general WAT compiler. The readable reference is runtime-source/orbit-core.wat.
 * No imports, one 64 KiB memory with a fixed maximum, and three numeric exports.
 */
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const u32 = value => { const bytes=[]; do { const next=value & 0x7f; value >>>=7; bytes.push(next | (value ? 0x80 : 0)); } while(value); return bytes; };
const vector = rows => [...u32(rows.length), ...rows.flat()];
const str = text => { const bytes = [...new TextEncoder().encode(text)]; return [...u32(bytes.length), ...bytes]; };
const section = (id, bytes) => [id, ...u32(bytes.length), ...bytes];
const f64 = 0x7c, i32 = 0x7f;
const signature = (parameters, result) => [0x60, ...vector(parameters.map(value=>[value])), ...vector([[result]])];
const get = index => [0x20, ...u32(index)];
const local = index => [0x21, ...u32(index)];
const exportName = (name, kind, index) => [...str(name), kind, ...u32(index)];
const body = (locals, operations) => { const bytes=[...vector(locals), ...operations,0x0b]; return [...u32(bytes.length),...bytes]; };
const advance = body([], [...get(0), ...get(1), ...get(2), 0xa2, 0xa0]);
// dx=x-px; dy=y-py; dx*dx + dy*dy <= radius*radius
const hits = body([[2,f64]], [...get(0), ...get(2), 0xa1, ...local(5), ...get(1), ...get(3), 0xa1, ...local(6),
  ...get(5), ...get(5),0xa2, ...get(6), ...get(6),0xa2,0xa0, ...get(4), ...get(4),0xa2,0x65]);
const increment = body([], [...get(0),0x41,1,0x6a]);
const moduleBytes=Uint8Array.from([0,0x61,0x73,0x6d,1,0,0,0,
  ...section(1,vector([signature([f64,f64,f64],f64),signature([f64,f64,f64,f64,f64],i32),signature([i32],i32)])),
  ...section(3,vector([[0],[1],[2]])),
  ...section(5,vector([[1,1,1]])),
  ...section(7,vector([exportName('advance',0,0),exportName('hits',0,1),exportName('increment',0,2),exportName('memory',2,0)])),
  ...section(10,vector([advance,hits,increment]))]);
if(!WebAssembly.validate(moduleBytes)) throw new Error('Generated owned module failed WebAssembly validation.');
const {instance}=await WebAssembly.instantiate(moduleBytes,{});
if(instance.exports.advance(0.2,0.5,0.1)!==0.25 || instance.exports.hits(0,0,0.3,0.4,0.51)!==1 || instance.exports.hits(0,0,0.3,0.4,0.49)!==0 || instance.exports.increment(12)!==13) throw new Error('Owned arithmetic semantics failed.');
if(WebAssembly.Module.imports(new WebAssembly.Module(moduleBytes)).length) throw new Error('Owned module unexpectedly imports host powers.');
const out=new URL('../public/runtime/',import.meta.url);
const manifest={schema:1,id:'wut-orbit-core',version:'1.0.0',file:'orbit-core.wasm',sha256:createHash('sha256').update(moduleBytes).digest('hex'),bytes:moduleBytes.length,memoryPages:1,memoryMaximumPages:1,imports:[],license:'MIT',source:'runtime-source/orbit-core.wat'};
if(process.argv.includes('--check')) {
 const stored=await readFile(new URL('orbit-core.wasm',out));
 const metadata=JSON.parse(await readFile(new URL('orbit-core.json',out),'utf8'));
 if(!Buffer.from(moduleBytes).equals(stored) || JSON.stringify(metadata)!==JSON.stringify(manifest)) throw new Error('Committed owned module differs from reproducible source encoder.');
 console.log('Owned WASM reproducibility and semantics passed:',manifest.sha256);
} else {
 await writeFile(new URL('orbit-core.wasm',out),moduleBytes);
 await writeFile(new URL('orbit-core.json',out),JSON.stringify(manifest,null,2)+'\n');
 console.log('Built owned WASM:',manifest.bytes,'bytes',manifest.sha256);
}
