import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// Original Wut 16-bit real-mode firmware. It is NOT an Android image or BIOS.
// Only this pinned program runs in the prototype: UART input I increments a
// counter in guest RAM, Z resets it, Q prints it. All other bytes are ignored.
// A real PIC/UART interrupt wakes HLT; the guest does not spin waiting for input.
export function buildGuest() {
  const code = [], labels = new Map(), fixups = [];
  const emit = (...bytes) => code.push(...bytes);
  const label = name => { if (labels.has(name)) throw new Error('duplicate-label'); labels.set(name, code.length); };
  const word = value => emit(value & 255, value >>> 8 & 255);
  const rel = (opcode, name) => { emit(opcode); fixups.push({ at: code.length, name, kind: 'rel8' }); emit(0); };
  const address = name => { fixups.push({ at: code.length, name, kind: 'abs16' }); word(0); };
  const dx = port => { emit(0xba); word(port); }; // MOV DX, imm16
  const out = value => emit(0xb0, value, 0xee); // MOV AL, imm8; OUT DX, AL
  const port = (number, value) => { dx(number); out(value); };
  const text = value => { for (const byte of Buffer.from(value, 'ascii')) out(byte); };

  label('entry');
  emit(0xfa, 0x31, 0xc0, 0x8e, 0xd8, 0x8e, 0xd0, 0xbc, 0x00, 0x70, 0xfc); // CLI; AX=0; DS=SS=0; SP=7000; CLD
  emit(0xc6, 0x06, 0x00, 0x05, 0x00); // MOV BYTE [0500], 0
  emit(0xc7, 0x06, 0x30, 0x00); address('irq4'); // interrupt vector 0Ch offset
  emit(0xc7, 0x06, 0x32, 0x00, 0x00, 0xf0); // vector segment F000
  emit(0xb0, 0x11, 0xe6, 0x20); // PIC init
  emit(0xb0, 0x08, 0xe6, 0x21); // IRQ vector base 08h
  emit(0xb0, 0x04, 0xe6, 0x21); // cascaded slave at IRQ2
  emit(0xb0, 0x01, 0xe6, 0x21); // 8086 mode
  emit(0xb0, 0xef, 0xe6, 0x21); // enable only IRQ4
  emit(0xb0, 0xff, 0xe6, 0xa1); // mask all slave IRQs
  port(0x3fb, 0x80); port(0x3f8, 1); port(0x3f9, 0); // UART divisor latch
  port(0x3fb, 3); port(0x3fc, 0x0b); port(0x3f9, 1); // 8N1; OUT2; receive IRQ
  dx(0x3f8); text('WUT-X86 READY\n');
  emit(0xfb); // STI
  label('idle'); emit(0xf4); rel(0xeb, 'idle'); // HLT; JMP idle

  label('irq4'); emit(0x50, 0x52); // PUSH AX; PUSH DX
  label('read'); dx(0x3fd); emit(0xec, 0xa8, 1); rel(0x74, 'ack'); // LSR data-ready
  dx(0x3f8); emit(0xec, 0x3c, 0x49); rel(0x74, 'increment'); // I
  emit(0x3c, 0x5a); rel(0x74, 'zero'); // Z
  emit(0x3c, 0x51); rel(0x74, 'report'); // Q
  rel(0xeb, 'read');
  label('increment'); emit(0xfe, 0x06, 0x00, 0x05, 0x80, 0x26, 0x00, 0x05, 0x0f); rel(0xeb, 'report');
  label('zero'); emit(0xc6, 0x06, 0x00, 0x05, 0x00);
  label('report'); dx(0x3f8); text('COUNT='); emit(0xa0, 0x00, 0x05, 0x3c, 0x0a); rel(0x72, 'digit');
  emit(0x04, 0x37); rel(0xeb, 'character');
  label('digit'); emit(0x04, 0x30);
  label('character'); emit(0xee); out(10); rel(0xeb, 'read');
  label('ack'); emit(0xb0, 0x20, 0xe6, 0x20, 0x5a, 0x58, 0xcf); // EOI; POP DX; POP AX; IRET

  for (const fix of fixups) {
    const target = labels.get(fix.name); if (target === undefined) throw new Error('undefined-label');
    if (fix.kind === 'rel8') { const value = target - fix.at - 1; if (value < -128 || value > 127) throw new Error('branch-range'); code[fix.at] = value & 255; }
    else { code[fix.at] = target & 255; code[fix.at + 1] = target >>> 8; }
  }
  if (code.length >= 0xfff0) throw new Error('firmware-too-large');
  const bytes = Buffer.alloc(65536, 0xff); bytes.set(code);
  bytes.set([0xea, 0x00, 0x00, 0x00, 0xf0], 0xfff0); // reset: far JMP F000:0000
  return { bytes, codeBytes: code.length, labels: Object.fromEntries(labels) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const guest = buildGuest(), path = new URL('./owned-counter.rom', import.meta.url);
  if (process.argv.includes('--check')) {
    if (!readFileSync(path).equals(guest.bytes)) throw new Error('owned-firmware-not-reproducible');
  } else writeFileSync(path, guest.bytes);
  process.stdout.write(JSON.stringify({ bytes: guest.bytes.length, codeBytes: guest.codeBytes, sha256: createHash('sha256').update(guest.bytes).digest('hex'), labels: guest.labels }) + '\n');
}
