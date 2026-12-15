import qrcode from 'qrcode-generator'

// Local-only renderer. Four white modules surround the symbol. Two pixels
// per cell keep modules square in a normal dark or light terminal.
export function terminalInvitation(code, compact = false) {
  const qr = qrcode(0, compact ? 'L' : 'M')
  qr.addData(code, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const dark = (y, x) => x >= 0 && x < n && y >= 0 && y < n && qr.isDark(y, x)
  const lines = []
  for (let y = -4; y < n + 4; y += 2) {
    let line = ''
    for (let x = -4; x < n + 4; x++) {
      line += ' ▀▄█'[Number(dark(y, x)) + 2 * Number(dark(y + 1, x))]
    }
    lines.push('\x1b[30;107m' + line + '\x1b[0m')
  }
  return lines.join('\n')
}
