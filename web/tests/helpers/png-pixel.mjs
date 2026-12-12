import { inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
/** Read one actual browser screenshot pixel (8-bit RGB/RGBA, non-interlaced PNG). */
export function screenshotPixel(bytes, xRatio, yRatio) {
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a','PNG signature');
 let width=0,height=0,bpp=0;const chunks=[];
 for(let offset=8;offset+12<=bytes.length;){const size=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8);assert.ok(offset+size+12<=bytes.length,'complete PNG chunk');const body=bytes.subarray(offset+8,offset+8+size);
  if(type==='IHDR'){width=body.readUInt32BE(0);height=body.readUInt32BE(4);assert.equal(body[8],8);assert.ok([2,6].includes(body[9]));assert.equal(body[12],0);bpp=body[9]===6?4:3;}
  if(type==='IDAT')chunks.push(body);offset+=size+12;if(type==='IEND')break;
 }
 assert.ok(width>0&&height>0&&width*height<100_000_000&&bpp,'bounded screenshot dimensions');
 const stride=width*bpp,raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:(stride+1)*height});assert.equal(raw.length,(stride+1)*height);
 const pixels=Buffer.alloc(stride*height);
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 for(let y=0;y<height;y++){const filter=raw[y*(stride+1)];assert.ok(filter<=4);for(let x=0;x<stride;x++){const a=x>=bpp?pixels[y*stride+x-bpp]:0,b=y?pixels[(y-1)*stride+x]:0,c=y&&x>=bpp?pixels[(y-1)*stride+x-bpp]:0;const delta=filter===0?0:filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):paeth(a,b,c);pixels[y*stride+x]=(raw[y*(stride+1)+1+x]+delta)&255;}}
 const x=Math.max(0,Math.min(width-1,Math.floor(xRatio*width))),y=Math.max(0,Math.min(height-1,Math.floor(yRatio*height))),offset=(y*width+x)*bpp;
 return {width,height,x,y,rgba:[pixels[offset],pixels[offset+1],pixels[offset+2],bpp===4?pixels[offset+3]:255]};
}
