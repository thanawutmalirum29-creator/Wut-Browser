import { crc32, deflateSync } from 'node:zlib'
import qrcode from 'qrcode-generator'

// Local, grayscale PNG. No code, screenshot or grant is sent to a QR service.
export function invitationImage(code, {columns, rows} = {}) {
  const qr = qrcode(0, 'L')
  qr.addData(code, 'Byte')
  qr.make()
  const n = qr.getModuleCount() + 8
  const dark = (x, y) => x >= 4 && y >= 4 && x < n-4 && y < n-4 && qr.isDark(y-4,x-4)
  const int = value => { const b = Buffer.alloc(4); b.writeUInt32BE(value); return b }
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.from(name), data])
    return Buffer.concat([int(data.length), bytes, int(crc32(bytes))])
  }
  // Four pixels per module with a four-module quiet zone fits Jupyter on iPad.
  const width = n*4
  const pixels = Buffer.alloc((width+1)*width)
  for (let y=0; y<width; y++) for (let x=0; x<width; x++) {
    pixels[y*(width+1)+x+1] = dark(x>>2, y>>2) ? 0 : 255
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR', Buffer.concat([int(width),int(width),Buffer.from([8,0,0,0,0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
  ])
  // Each terminal cell holds two modules. Reserve room below the symbol.
  const lines = []
  if (columns > n && rows >= Math.ceil(n/2) + 4) {
    for (let y=0; y<n; y+=2) {
      let line = ''
      for (let x=0; x<n; x++) line += ' ▀▄█'[Number(dark(x,y))+2*Number(dark(x,y+1))]
      lines.push('\x1b[30;107m'+line+'\x1b[0m')
    }
  }
  return { png, lines }
}
