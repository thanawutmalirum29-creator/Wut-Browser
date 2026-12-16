// Signature validation happens on every load, including after restoring a backup.
// Only three bounded numbers reach the receiver. No remote markup or executable code.
const pin = 'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAijXzGQ5e+o6CUUX9XuSxcwId57+VcmTdQFW2pRciUaK0oR2/0ZWKHllh1LynG9qOnmI6qcBgFSjr4LKIRQUsPGww3Yy86a/kN/9d2Urf4TAXMDGtO2R468HUd7k1iMD04lSSpFJuP7sny3OfI6xqQ6LV/qc8GFmXTpK3K+DCLkx7/p/eAu+wJA+D1jzcfDr/r4zmBd4GQAQvVzu2ocbwBIQgMdlFS0OGgmioSWgA0JZQgE8tsE/JVluaPX1jLlXtmKH7UwARrueQ7VrAM4ywWgC3Iuz2n3XEOp+vZXQuVeiP558xhQONVw83BU3k8Hor2Oy3tSSTk2jyY0Hq72AaTcaBrFEhT1G9DHs6RwCHiq8MkSnoq2uU/gn+MoHoqo1BtWjyCk2o+nByF3s60ZLmE+I5117CfVPpsLvcoDsAC4J/hwjIdgRtUXsJ7i9kdRa3yT0+Nk4UAXzIick+xuA7/LdlsIqzc1rnb8ognWLOaPQw5/MQ9+2XFD1PhOhNfLOWsJDYIsEirxuWYsQdcmZdRYom0ABpF3Dlt7CBH62twMgtqzq7HD21fZjhS+KIaRXiLxIJUDsrTP+IVxIh0xt+9fSrNY+cuhd1GKW3ekpWrRFAXrbgteH0Za5UYrLZO2+F1Mcf5k3kRDabKw39pXogn6VJ7/V9V9jtAdg7syqUX6ECAwEAAQ==';
const storageKey = 'wut.delivery.v1';
const preference = 'wut.check-when-idle';
type Profile = {revision:number; rttMs:number; lowFps:number; loadPercent:number};
type Envelope = {payload:string; signature:string};
type State = {current?:Envelope; previous?:Envelope; highest?:number};
let active: Profile | undefined;

function read(): State {
  try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; }
  catch { return {}; }
}

function bytes(base64: string) {
  if (typeof base64 !== 'string' || base64.length > 32768) throw Error('Invalid size');
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

async function verify(envelope: Envelope) {
  const payload = bytes(envelope.payload);
  const key = await crypto.subtle.importKey('spki', bytes(pin),
    {name:'RSASSA-PKCS1-v1_5', hash:'SHA-256'}, false, ['verify']);
  if (!await crypto.subtle.verify(key.algorithm, key, bytes(envelope.signature), payload)) throw Error('Signature');
  const profile = JSON.parse(new TextDecoder().decode(payload));
  if (profile.format !== 'wut-delivery-v1') throw Error('Profile');
  const value = (name:string, min:number, max:number): number => {
    const n = profile[name];
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error('Bounds');
    return n;
  };
  return {revision:value('revision',1,2147483647), rttMs:value('rttMs',100,1500),
    lowFps:value('lowFps',3,30), loadPercent:value('loadPercent',60,100)};
}

export function diagnosticParameters(): Record<string,string> {
  return active ? {rttMs:String(active.rttMs), lowFps:String(active.lowFps), loadPercent:String(active.loadPercent)} : {};
}

async function getProfile(): Promise<Envelope> {
  if (window.wutDesktop) return window.wutDesktop.streamProfile();
  const response = await fetch(import.meta.env.BASE_URL + 'wut-update.json',
    {cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)});
  if (!response.ok || Number(response.headers.get('content-length')) > 32768) throw Error('Unavailable');
  const raw = await response.text();
  if (raw.length > 32768) throw Error('Size');
  return JSON.parse(raw);
}

async function load() {
  const {current, previous} = read();
  for (const entry of [current, previous]) {
    if (entry) {
      try { return await verify(entry); } catch { /* fall back to a verified backup */ }
    }
  }
}

export function setupDelivery(idle: () => boolean) {
  const panel = document.querySelector<HTMLElement>('#delivery-settings')!;
  const check = panel.querySelector('input')!;
  const apply = panel.querySelector<HTMLButtonElement>('#profile-update')!;
  const undo = panel.querySelector<HTMLButtonElement>('#profile-restore')!;
  const status = panel.querySelector('output')!;
  const text = (en:string, th:string) => document.documentElement.lang === 'th' ? th : en;
  const refresh = () => {
    panel.querySelector('small')!.textContent = active ? 'r' + active.revision :
      text('Built-in', 'ค่าเริ่มต้น');
    panel.querySelector('span')!.textContent = text('Check when idle while open', 'ตรวจเมื่อว่างระหว่างเปิดแอป');
    panel.querySelector('p')!.textContent = text('Signed Cloud diagnostics apply to new streams. You decide when to restart.',
      'ค่าการวิเคราะห์ Cloud ที่ลงลายเซ็นจะใช้กับสตรีมใหม่ คุณเลือกเวลาเริ่มแอปใหม่ได้เอง');
    apply.textContent = text('Update diagnostics','อัปเดตค่าการวิเคราะห์');
    undo.textContent = text('Restore previous settings','คืนค่าก่อนหน้า');
    undo.hidden = !active;
  };
  new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  const restore = async () => { active = await load(); refresh(); };
  void restore();
  window.addEventListener('storage', event => { if (event.key === storageKey) void restore(); });
  const change = async (rollback:boolean) => {
    apply.disabled = undo.disabled = true;
    status.textContent = text('Checking…','กำลังตรวจ…');
    try {
      if (rollback) {
        const {previous,highest} = read();
        if (previous) await verify(previous);
        localStorage.setItem(storageKey, JSON.stringify({current:previous,highest}));
      } else {
        const receipt = await getProfile(), next = await verify(receipt);
        const {current, previous, highest = 0} = read();
        if (next.revision < highest) throw Error('Stale revision');
        const prior = current && await verify(current).catch(() => undefined);
        const backup = prior && prior.revision !== next.revision ? current : previous;
        localStorage.setItem(storageKey, JSON.stringify({current:receipt,previous:backup,highest:next.revision}));
      }
      await restore();
      status.textContent = text('Ready for new streams','พร้อมใช้กับสตรีมใหม่');
    } catch {
      status.textContent = text('Could not verify or save. Kept current settings.', 'ตรวจหรือบันทึกไม่สำเร็จ คงค่าเดิมไว้');
    } finally { apply.disabled = undo.disabled = false; }
  };
  apply.onclick = () => change(false);
  undo.onclick = () => change(true);
  try { check.checked = localStorage.getItem(preference) === 'yes'; } catch { check.disabled = true; }
  check.onchange = () => {
    try { localStorage.setItem(preference, check.checked ? 'yes' : 'no'); }
    catch { check.checked = false; }
  };
  let last = 0;
  const poll = () => {
    if (!check.checked || !idle() || !navigator.onLine || Date.now() - last < 12*3600000) return;
    const button = document.querySelector<HTMLButtonElement>(window.wutDesktop ? '#desktop-update' : '#check-update');
    if (!button || button.disabled) return;
    last = Date.now();
    button.click();
  };
  setTimeout(poll, 30000);
  setInterval(poll, 60000);
  refresh();
}
