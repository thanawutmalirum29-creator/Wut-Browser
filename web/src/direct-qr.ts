// Decode only a user-selected image. This short-lived worker needs no network
// or camera access and sends back only a syntactically valid Wut invitation.
import jsQR from 'jsqr';

async function readInvitation(file: File): Promise<string | undefined> {
  if (file.size > 8 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type)) return;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
    if (Math.min(width, height) < 160) return;
    const context = new OffscreenCanvas(width, height).getContext('2d')!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const result = jsQR(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: 'dontInvert' });
    return result && /^WUT[12]\.[A-Za-z0-9_-]{1,1200}$/.test(result.data) ? result.data : undefined;
  } finally { bitmap.close(); }
}
self.onmessage = ({ data }) => {
  if (data instanceof ImageData) {
    const code = jsQR(data.data, data.width, data.height)?.data;
    self.postMessage(code && /^WUT[12]\.[A-Za-z0-9_-]{1,1200}$/.test(code) ? code : null);
    return;
  }
  void readInvitation(data).then(code => self.postMessage(code), () => self.postMessage(null));
};
