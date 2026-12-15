// Frames stay on this device. Never send an arbitrary scanned URL to a tab.
export function scanCamera(video: HTMLVideoElement, found: (code: string) => void, failed: () => void) {
  let stream: MediaStream | undefined, reader: Worker | undefined;
  let timer = 0, stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    reader?.terminate();
    stream?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    document.removeEventListener('visibilitychange', hide);
    window.removeEventListener('pagehide', stop);
  };
  function hide() { if (document.hidden) stop(); }
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', stop);
  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false,
      });
      if (stopped) return stop();
      video.hidden = false;
      video.srcObject = stream;
      await video.play();
      if (stopped) return;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      reader = new Worker(new URL('./direct-qr.ts', import.meta.url), { type: 'module' });
      function sample() {
        if (stopped) return;
        const size = Math.min(video.videoWidth, video.videoHeight);
        if (!size) { timer = window.setTimeout(sample, 250); return; }
        const edge = canvas.width = canvas.height = Math.min(960, size);
        context.drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, edge, edge);
        const pixels = context.getImageData(0, 0, edge, edge);
        reader!.postMessage(pixels, [pixels.data.buffer]);
      }
      reader.onmessage = ({ data }) => {
        if (stopped) return;
        if (data) { stop(); found(data); }
        else timer = window.setTimeout(sample, 240);
      };
      reader.onerror = () => { stop(); failed(); };
      sample();
    } catch { if (!stopped) { stop(); failed(); } }
  }
  void start();
  return stop;
}
