'use strict';
const node = id => document.getElementById(id);
const documentId = crypto.randomUUID();
node('document').textContent = documentId;
node('origin').textContent = location.origin;
const visibility = () => { node('visibility').textContent = document.visibilityState; };
document.addEventListener('visibilitychange', visibility); visibility();
function error(e) { node('error').textContent = String(e instanceof Error ? e.message : e); }
try {
  const gl = node('canvas').getContext('webgl');
  if (!gl) node('webgl').textContent = 'Unavailable in this browser';
  else {
    const shader = (kind,source) => { const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s; };
    const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec2 position; void main(){gl_Position=vec4(position,0.0,1.0);}'));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,'precision mediump float; void main(){gl_FragColor=vec4(0.396,0.882,0.773,1.0);}'));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));gl.useProgram(program);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.22,-.6,.22,-.6,0,.6]),gl.STATIC_DRAW);const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);gl.clearColor(.098,.118,.169,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3);
    node('webgl').textContent='Created; triangle drawn (owned page only)';
  }
} catch(e) { node('webgl').textContent='Could not draw'; error(e); }
node('sound').addEventListener('click',async()=>{
  try {const Constructor=window.AudioContext||window.webkitAudioContext;if(!Constructor)throw new Error('AudioContext unavailable');const context=new Constructor();await context.resume();const oscillator=context.createOscillator(),gain=context.createGain();oscillator.type='sine';oscillator.frequency.value=440;gain.gain.value=.08;oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+.2);node('audio').textContent=`${context.state}; short tone requested (audibility not measured)`;oscillator.onended=()=>{void context.close();};}catch(e){error(e);}
});
node('fullscreen').disabled=!document.fullscreenEnabled;
node('fullscreen').addEventListener('click',()=>{void (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(error);});
const key='wut-playground-marker';
async function database() {return new Promise((resolve,reject)=>{const r=indexedDB.open('wut-playground',1);r.onupgradeneeded=()=>r.result.createObjectStore('values');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function dbRead() {if(indexedDB.databases && !(await indexedDB.databases()).some(x=>x.name==='wut-playground'))return null;const db=await database();try{return await new Promise((resolve,reject)=>{const r=db.transaction('values').objectStore('values').get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});}finally{db.close();}}
async function dbWrite(value) {const db=await database();try{await new Promise((resolve,reject)=>{const tx=db.transaction('values','readwrite');tx.objectStore('values').put(value,key);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});}finally{db.close();}}
async function read() {
  try {const cached=await caches.match(new URL('/lab/marker',location.origin).href,{cacheName:'wut-playground'});const result={documentId,cookie:document.cookie.split('; ').find(x=>x.startsWith(key+'='))?.slice(key.length+1)??null,localStorage:localStorage.getItem(key),sessionStorage:sessionStorage.getItem(key),indexedDB:await dbRead(),cacheStorage:cached?await cached.text():null};node('result').textContent=JSON.stringify(result,null,2);node('error').textContent='';}catch(e){error(e);}
}
node('save').addEventListener('click',async()=>{
  try {const marker=node('marker').value.trim();if(!marker)throw new Error('Enter a marker first');document.cookie=`${key}=${encodeURIComponent(marker)}; Path=/lab/; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`;localStorage.setItem(key,marker);sessionStorage.setItem(key,marker);await dbWrite(marker);const cache=await caches.open('wut-playground');await cache.put(new URL('/lab/marker',location.origin).href,new Response(marker));await read();}catch(e){error(e);}
});
node('read').addEventListener('click',()=>void read());
void read();
