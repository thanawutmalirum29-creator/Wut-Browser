import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = new URL('../../', import.meta.url);
const pins = {
  'vendor/libv86.mjs': '65891be1bf55be4f6d77e29e0aedd3c661c723916063620b14432d321cbba1c9',
  'vendor/v86.wasm': '89743e8a7cceb91f8a702b0bd84b975711e7feacff7803f577cde3cb4087502a',
  'owned-counter.rom': '87d07d6a60b52727f051faa131a9e8bebe6c5d78385fcb95d03d8b89a12accff',
};
const hash = value => createHash('sha256').update(new Uint8Array(value)).digest('hex');
const buffers = {};
for (const [name, expected] of Object.entries(pins)) {
  const bytes = await readFile(new URL(name, root)); assert.equal(hash(bytes), expected);
  buffers[name] = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const { V86 } = await import(new URL('vendor/libv86.mjs', root));
const report = { schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'Node feasibility: unchanged pinned upstream CPU, original Wut ROM, documented hda ArrayBuffer option; no private-state mutation, vendor patch, browser or OS qualification.',
  hashes: pins, hda: { bytes: 1048576, content: 'owned zero-filled buffer generated in memory', sha256: hash(new ArrayBuffer(1048576)) }, observations: [] };
const emulators = [];
const wait = async predicate => { const until = performance.now() + 15000; while (!predicate()) { if (performance.now() >= until) throw new Error('owned-guest-deadline'); await new Promise(resolve => setTimeout(resolve, 5)); } };
async function boot(label) {
  const row = { label, stdout: '' };
  const emulator = new V86({ wasm_fn: async imports => (await WebAssembly.instantiate(buffers['vendor/v86.wasm'], imports)).instance.exports,
    memory_size: 8 * 1024 * 1024, vga_memory_size: 2 * 1024 * 1024,
    bios: { buffer: buffers['owned-counter.rom'].slice(0) }, hda: { buffer: new ArrayBuffer(1048576) },
    autostart: false, disable_keyboard: true, disable_mouse: true, disable_speaker: true });
  emulators.push(emulator);
  emulator.add_listener('serial0-output-byte', byte => { row.stdout += String.fromCharCode(byte); });
  await new Promise(resolve => emulator.add_listener('emulator-ready', resolve));
  await emulator.run(); await wait(() => row.stdout.includes('WUT-X86 READY\n'));
  assert.equal(emulator.read_memory(0x500, 1)[0], 0);
  return { emulator, row };
}
try {
  const first = await boot('first');
  first.emulator.serial0_send('IIQ'); await wait(() => first.row.stdout.endsWith('COUNT=2\nCOUNT=2\n'));
  await first.emulator.stop(); assert.equal(first.emulator.is_running(), false);
  const saved = await first.emulator.save_state(); assert.equal(first.emulator.read_memory(0x500, 1)[0], 2);
  report.snapshot = { bytes: saved.byteLength, sha256: hash(saved), guestCounter: 2 };
  await first.emulator.run(); first.emulator.serial0_send('I'); await wait(() => first.row.stdout.endsWith('COUNT=3\n')); await first.emulator.stop();
  await first.emulator.restore_state(saved); assert.equal(first.emulator.read_memory(0x500, 1)[0], 2);
  await first.emulator.run(); first.emulator.serial0_send('Q'); await wait(() => first.row.stdout.endsWith('COUNT=2\n')); await first.emulator.stop();
  report.observations.push({ ...first.row, phase: 'restore-same-instance', guestCounter: first.emulator.read_memory(0x500, 1)[0], instructions: first.emulator.get_instruction_counter(), running: first.emulator.is_running() });
  const second = await boot('fresh-second'); await second.emulator.stop();
  await second.emulator.restore_state(saved.slice(0)); assert.equal(second.emulator.read_memory(0x500, 1)[0], 2);
  await second.emulator.run(); second.emulator.serial0_send('I'); await wait(() => second.row.stdout.endsWith('COUNT=3\n')); await second.emulator.stop();
  assert.equal(second.emulator.read_memory(0x500, 1)[0], 3); assert.equal(first.emulator.read_memory(0x500, 1)[0], 2);
  report.observations.push({ ...second.row, phase: 'restore-fresh-instance-and-continue', guestCounter: second.emulator.read_memory(0x500, 1)[0], firstGuestStill: first.emulator.read_memory(0x500, 1)[0], running: second.emulator.is_running() });
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); process.exitCode = 1; }
finally {
  for (const emulator of emulators) await emulator.destroy();
  report.finished = new Date().toISOString(); await writeFile(new URL('./report.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report, null, 2));
}
