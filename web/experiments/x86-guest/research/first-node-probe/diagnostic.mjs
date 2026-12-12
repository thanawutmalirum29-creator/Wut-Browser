import { V86 } from '../../Wut-Browser-web-x86-guest/web/experiments/x86-guest/vendor/libv86.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root = new URL('../../Wut-Browser-web-x86-guest/web/experiments/x86-guest/', import.meta.url);
const buf = name => { const b = readFileSync(new URL(name, root)); return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength); };
const wasm=buf('vendor/v86.wasm'), rom=buf('owned-counter.rom');
const report={scope:'Actual Node-hosted upstream WASM CPU and original 16-bit Wut firmware feasibility only, not browser/Android qualification',started:new Date().toISOString(),status:'running',observations:[]};
const wait=async predicate=>{const until=performance.now()+10000;while(performance.now()<until){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw new Error('native-guest-deadline');};
let emulator;
try {
  let stdout=''; emulator=new V86({wasm_fn: async imports=>(await WebAssembly.instantiate(wasm,imports)).instance.exports,memory_size:8*1024*1024,vga_memory_size:2*1024*1024,bios:{buffer:rom},autostart:false,disable_keyboard:true,disable_mouse:true,disable_speaker:true});
  emulator.add_listener('serial0-output-byte',byte=>{stdout+=String.fromCharCode(byte);});
  await new Promise(resolve=>emulator.add_listener('emulator-ready',resolve));
  await emulator.run(); await wait(()=>stdout.includes('WUT-X86 READY\n'));
  report.observations.push({phase:'boot',stdout,instructions:emulator.get_instruction_counter(),guestCounter:Array.from(emulator.read_memory(0x500,1)),running:emulator.is_running()});
  emulator.serial0_send('IIQ'); await wait(()=>stdout.endsWith('COUNT=2\nCOUNT=2\n'));assert.equal(emulator.read_memory(0x500,1)[0],2);
  await emulator.stop(); const state=await emulator.save_state(); assert.equal(emulator.is_running(),false);
  report.observations.push({phase:'input-and-native-save',stdout,guestCounter:Array.from(emulator.read_memory(0x500,1)),instructions:emulator.get_instruction_counter(),stateBytes:state.byteLength,stateSha256:createHash('sha256').update(new Uint8Array(state)).digest('hex')});
  await emulator.run();emulator.serial0_send('I');await wait(()=>stdout.endsWith('COUNT=3\n'));await emulator.stop();
  const pci=emulator.v86.cpu.devices.pci; report.badBars=[]; for(let i=0;i<256;i++){const device=pci.devices[i],space=pci.device_spaces[i];if(!device||!space)continue;for(let j=0;j<device.pci_bars.length;j++){const value=space[4+j];if((value&1)&&!device.pci_bars[j])report.badBars.push({i,bar:j,value,deviceName:device.name});}}
  await emulator.restore_state(state);assert.equal(emulator.read_memory(0x500,1)[0],2);await emulator.run();emulator.serial0_send('Q');await wait(()=>stdout.endsWith('COUNT=2\n'));
  report.observations.push({phase:'actual-state-restore',guestCounter:Array.from(emulator.read_memory(0x500,1)),stdout});report.status='passed';
} catch(error) {report.status='failed';report.error=String(error?.stack??error);process.exitCode=1;}
finally {if(emulator)await emulator.destroy();report.finished=new Date().toISOString();writeFileSync(new URL('./diagnostic-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n');process.stdout.write(JSON.stringify({status:report.status,error:report.error,observations:report.observations,badBars:report.badBars})+'\n');}
