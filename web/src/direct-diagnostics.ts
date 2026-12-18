import { APP_VERSION } from './pwa';

const labels = {
  code: 'QR / Connection Code', clock: 'Device time', storage: 'Encrypted storage',
  endpoint: 'Public endpoint', tls: 'TLS', https: 'HTTPS', cors: 'CORS',
  httpsProof: 'HTTPS HMAC', wss: 'WebSocket', wssProof: 'WSS HMAC', pair: 'Pairing',
  grant: 'Device grant', discovery: 'Host discovery', open: 'Remote session',
  frame: 'Decoded image', control: 'Input ACK',
};
const reasons: Record<string, [string, string]> = {
  expired: ['Check the clock or request a fresh temporary code. Reusable QR codes do not expire.', 'ตรวจเวลาเครื่องหรือขอรหัสชั่วคราวใหม่ QR แบบใช้ซ้ำไม่มีวันหมดอายุ'],
  native: ['This host can be reached only from the Android or Desktop app right now.', 'โฮสต์นี้ยังไม่พร้อมสำหรับเว็บ ตอนนี้เชื่อมตรงได้ด้วยแอป Android หรือ Desktop'],
  relay: ['The web connection service is unavailable. No address is needed.', 'บริการเชื่อมต่อผ่านเว็บยังไม่พร้อม คุณไม่ต้องกรอกที่อยู่'],
  mismatch: ['The host and web app use different approved relays. Pairing stopped for safety.', 'โฮสต์และเว็บใช้ Relay ที่อนุญาตคนละตัว จึงหยุดจับคู่เพื่อความปลอดภัย'],
  peer: ['Check the WUT2 host and network route.', 'ตรวจเครื่อง WUT2 และเส้นทางเครือข่าย'],
  skew: ['The two device clocks differ. Enable automatic time on both devices.', 'เวลาสองเครื่องไม่ตรงกัน เปิดตั้งเวลาอัตโนมัติทั้งสองเครื่อง'],
  invalid: ['Invalid code or endpoint.', 'รหัสหรือที่อยู่ไม่ถูกต้อง'],
  proof: ['Host identity proof did not match.', 'หลักฐานยืนยันเครื่องไม่ตรงกัน'],
  worker: ['Direct worker could not load. Check for an app update.', 'โหลด Direct Worker ไม่ได้ ตรวจอัปเดตเว็บ'],
  csp: ['The worker security policy blocked this connection.', 'นโยบายความปลอดภัยของ Worker ปิดกั้นการเชื่อมต่อ'],
  network: ['No readable response. This browser cannot distinguish DNS, TLS or a network failure.', 'ไม่ได้รับคำตอบที่อ่านได้ เบราว์เซอร์แยกสาเหตุ DNS, TLS หรือเครือข่ายไม่ได้'],
  preflight: ['HTTPS responds, but the browser could not read the POST. Check preflight and the exact Web origin.', 'HTTPS ตอบ แต่เบราว์เซอร์อ่าน POST ไม่ได้ ตรวจ Preflight และ Origin ของเว็บ'],
  response: ['Unexpected Host response.', 'รูปแบบคำตอบจากเครื่องไม่ถูกต้อง'],
  wss: ['WebSocket closed before the challenge completed.', 'WebSocket ปิดก่อนยืนยันเครื่องสำเร็จ'],
  storage: ['Could not save encrypted access on this device.', 'บันทึกสิทธิ์เข้ารหัสบนอุปกรณ์นี้ไม่ได้'],
  timeout: ['Request timed out.', 'หมดเวลารอคำตอบ'],
  qr: ['QR image unreadable.', 'อ่านรูป QR ไม่ได้'],
  camera: ['Camera unavailable. Allow camera access or select an image.', 'ใช้กล้องไม่ได้ อนุญาตกล้องหรือเลือกรูป QR'],
  http: ['Request rejected by the server.', 'เซิร์ฟเวอร์ปฏิเสธคำขอ'],
  403: ['Access refused. Check the invitation or saved device.', 'ถูกปฏิเสธสิทธิ์ ตรวจรหัสหรือเครื่องที่บันทึกไว้'],
  410: ['The remote session has ended.', 'เซสชันบนเครื่องสิ้นสุดแล้ว'],
  429: ['Rate or resource limit. Wait before retrying.', 'คำขอถี่เกินไปหรือทรัพยากรไม่พอ รอก่อนทดสอบใหม่'],
  503: ['Host or session temporarily unavailable.', 'เครื่องหรือเซสชันยังไม่พร้อม'],
  decode: ['Could not decode the frame.', 'ถอดรหัสภาพไม่ได้'],
};
export type Step = { stage: string; state: 'PASS' | 'FAIL'; ms?: number; status?: number; reason?: string };
const th = () => document.documentElement.lang === 'th';
export function explanation(error: { reason?: string; status?: number; stage?: string }) {
  if (error.stage === 'pair' && error.reason === 'peer') {
    if (error.status === 403) return th()
      ? 'โฮสต์ไม่รับรหัสนี้ สร้าง QR ใหม่สำหรับเครื่องนี้ รหัสที่จับคู่แล้วใช้ซ้ำไม่ได้'
      : 'The host rejected this invitation. Generate a fresh QR for this device. A used code cannot be reused.';
    if (error.status === 503) return th()
      ? 'ยังติดต่อโฮสต์ไม่ได้ เปิด Cloud Host รอให้เชื่อมต่อ Relay แล้วสร้าง QR ใหม่'
      : 'Host unavailable. Open Cloud Host, wait for the relay to connect, then generate a fresh QR.';
  }
  return (reasons[String(error.status)] ?? reasons[error.reason ?? ''] ?? reasons.network)[Number(th())];
}

export function connectionReport() {
  const panel = document.querySelector<HTMLElement>('#direct-report')!;
  const list = panel.querySelector('ol')!;
  const version = panel.querySelector('small')!;
  const copy = panel.querySelector<HTMLButtonElement>('#copy-report')!;
  const records = new Map<string, Step>();
  let hostVersion = '—';
  let peer = false;
  let target = '';
  let currentTab = '';
  function render() {
    version.textContent = (peer ? (location.protocol === 'wut:' ? 'Desktop · WUT2' : 'Web ' + APP_VERSION + ' · WUT2') : 'Web ' + APP_VERSION + ' · Host ' + hostVersion);
    list.replaceChildren(...Object.entries(labels).filter(([key]) =>
      !peer || records.has(key) || ['pair','discovery','open','frame','control'].includes(key)).map(([key, name]) => {
      const item = document.createElement('li');
      const step = records.get(key);
      const state = step?.state ?? 'PENDING';
      item.dataset.state = state;
      const label = document.createElement('span');
      label.textContent = name;
      const value = document.createElement('b');
      value.textContent = [state, step?.status && 'HTTP ' + step.status,
        step?.ms != null && Math.round(step.ms) + ' ms'].filter(Boolean).join(' · ');
      item.append(label, value);
      if (state === 'FAIL' && step) {
        const message = document.createElement('span');
        message.textContent = explanation(step);
        item.append(message);
      }
      return item;
    }));
  }
  function update(step: Step) {
    if (!Object.hasOwn(labels, step?.stage) || !['PASS','FAIL'].includes(step.state)) return;
    // Only these scalar fields are shown or copied. Never serialize a worker
    // response, a URL, an exception message or content from the remote page.
    if (['peer','native','relay','mismatch'].includes(step.reason ?? '')) peer = true;
    records.set(step.stage, { stage: step.stage, state: step.state,
      ms: Number.isFinite(step.ms) ? step.ms : undefined,
      status: Number.isInteger(step.status) && step.status! >= 100 && step.status! < 600 ? step.status : undefined,
      reason: Object.hasOwn(reasons, step.reason ?? '') ? step.reason : undefined });
    render();
  }
  copy.onclick = async () => {
    const report = [version.textContent, ...Array.from(list.children, row =>
      Array.from(row.children, child => child.textContent).join(' · '))].join('\n');
    const fallback = panel.querySelector('textarea')!;
    try {
      await navigator.clipboard.writeText(report);
      fallback.hidden = true;
      panel.querySelector('output')!.textContent = th() ? 'คัดลอกแล้ว' : 'Copied';
    } catch { fallback.value = report; fallback.hidden = false; fallback.select(); }
  };
  return {
    update, render,
    begin(id = '', isPeer = false) {
      target = id; peer = isPeer; currentTab = ''; records.clear(); hostVersion = '—';
      panel.hidden = false;
      panel.querySelector('output')!.textContent = '';
      panel.querySelector('textarea')!.hidden = true;
      render();
    },
    host(id: string, value?: string, nativePeer = false) {
      peer = nativePeer;
      target = id;
      if (value && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value)) hostVersion = value;
      render();
    },
    session(id: string, tab: string, step: Step) {
      if (!id || target !== id || !['open', 'frame', 'control'].includes(step?.stage)) return;
      if (currentTab !== tab && step.stage !== 'open' && currentTab) return;
      if (currentTab !== tab) {
        for (const stage of ['open','frame','control']) records.delete(stage);
        currentTab = tab;
      }
      update(step);
    },
  };
}
