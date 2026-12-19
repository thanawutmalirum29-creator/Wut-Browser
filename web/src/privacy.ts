import './privacy.css';

type Status = 'Isolated'|'Shared'|'Not Verified'|'Unsupported';
type Options = {
  thai: boolean; desktop: boolean; active?: string;
  profiles: {label: string; panes: HTMLElement[]}[];
};

// Only a positive read of a random test marker proves sharing. An exception, a
// blocked frame or a missing key cannot establish an isolated external store.
function shellCheck(): Status {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Wut storage check';
  let key: string | undefined;
  try {
    key = 'wut.check.' + crypto.randomUUID();
    const marker = crypto.randomUUID();
    document.body.append(frame);
    localStorage.setItem(key, marker);
    return frame.contentWindow?.localStorage.getItem(key) === marker ? 'Shared' : 'Not Verified';
  } catch { return 'Not Verified'; }
  finally {
    frame.remove();
    try { if (key) localStorage.removeItem(key); } catch { /* storage is unavailable */ }
  }
}

export function privacyPanel({thai,desktop,active,profiles}: Options): HTMLElement {
  const t = (en: string, th: string) => thai ? th : en;
  const panel = document.createElement('section');
  panel.className = 'isolation-view';
  function add<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, parent: HTMLElement = panel) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function line(title: string, value: string, state?: Status) {
    const row = add('div','');
    add('span',title,row);
    const result = add('strong',value,row);
    if (state) result.dataset.status = state;
  }
  const remote = active === 'cloud';
  const browser = desktop ? 'Desktop • Chromium' : 'Web / PWA';
  const mode = remote ? 'Cloud • ' + t('Host not verified', 'ยังไม่ยืนยันโฮสต์') :
    active === 'lab' ? t('Owned site lab','พื้นที่ทดลองของ Wut') : browser;
  const local = () => profiles.flatMap(p=>p.panes).filter(p=>p.dataset.kind === 'desktop');
  const bound = () => local().filter(p=>p.dataset.profileBound === 'true' && p.dataset.profileId);
  const ids = () => new Set(bound().map(p=>p.dataset.profileId));
  function bindings(): Status {
    if (!desktop || remote || !local().length || local().length !== bound().length) return 'Not Verified';
    return ids().size === local().length ? 'Isolated' : 'Shared';
  }
  const state: Status = remote ? 'Not Verified' : desktop ? bindings() : 'Unsupported';
  add('h3',mode);
  line(t('External site isolation','การแยกข้อมูลเว็บไซต์ภายนอก'),state,state);
  line(t('Verified local engine profiles','โปรไฟล์เอนจินในเครื่องที่ยืนยันแล้ว'),String(ids().size));
  add('p',remote ? t('The host runs the website. The receiver has no access to its storage boundary.',
      'เว็บไซต์ทำงานที่โฮสต์ ฝั่งรับตรวจการแยกข้อมูลของโฮสต์โดยตรงไม่ได้') :
    desktop ? t('Isolated refers to the attached Chromium partitions. Sleeping tabs and individual storage APIs need separate checks.',
      'Isolated ยืนยันเฉพาะพาร์ทิชัน Chromium ที่เปิดอยู่ แท็บพักและข้อมูลแต่ละประเภทต้องทดสอบแยก') :
      t('Safari, Chromium and Firefox manage storage by site and browser context. A Wut workspace or embedded page cannot request a private external cookie jar. For separate logins, use a supported native profile or Firefox Containers.',
        'Safari, Chromium และ Firefox จัดเก็บข้อมูลตามเว็บไซต์และบริบทของเบราว์เซอร์ ชื่อโปรไฟล์หรือหน้าเว็บฝังใน Wut ไม่รับประกันว่าบัญชีแยกกัน หากต้องการแยกบัญชี ให้ใช้โปรไฟล์ในแอปที่รองรับหรือ Firefox Containers'));
  if (!desktop && !remote) add('p',t('Temporary sessions may lose cached website data after the last tab closes. Keep a native profile for sign-ins you need to reopen.',
    'เมื่อปิดแท็บสุดท้ายในเซสชันชั่วคราว แคชเว็บไซต์อาจหายได้ หากต้องการกลับมาใช้บัญชีเดิม ให้เก็บโปรไฟล์ไว้ในแอปที่รองรับ'));
  add('h4',t('Workspaces in this window','พื้นที่ทำงานในหน้าต่างนี้'));
  for (const profile of profiles) {
    line(profile.label,profile.panes.length+' '+t('tabs','แท็บ'));
    if (desktop) for (const pane of profile.panes.filter(p=>p.dataset.kind === 'desktop')) {
      const group = pane.dataset.profileId;
      const verified = pane.dataset.profileBound === 'true' && !!group;
      const status = verified ? (bound().filter(p=>p.dataset.profileId===group).length===1?'Isolated':'Shared') : 'Not Verified';
      line(t('Local tab','แท็บในเครื่อง')+' '+(pane.dataset.sessionNumber || '–'),status,status);
    }
  }
  add('h4',t('What is separate','ข้อมูลที่แยกได้'));
  add('p',t('Wut keeps workspace settings, saved sites and tab lists by launcher profile. A bound Desktop partition also separates local Chromium site data. Web profiles share the browser’s site rules.',
    'Wut แยกการตั้งค่า รายการเว็บที่บันทึกและแท็บตามพื้นที่ทำงาน บนเดสก์ท็อป พาร์ทิชันที่ผูกแล้วแยกข้อมูลเว็บใน Chromium ได้ ส่วนเว็บใช้กฎของเบราว์เซอร์'));
  add('h4',t('Shared or unverified','ข้อมูลร่วมและข้อจำกัด'));
  add('p',t('IP address, screen size, language, device capabilities and sign-ins can link activity. Wut cannot verify external cookies, workers, cache or permissions from a web page.',
    'IP ขนาดหน้าจอ ภาษา ความสามารถของอุปกรณ์ และการใช้บัญชีเดิม อาจเชื่อมโยงกิจกรรมได้ หน้าเว็บ Wut ตรวจคุกกี้ เวิร์กเกอร์ แคช หรือสิทธิ์ของเว็บภายนอกไม่ได้'));
  const test = add('button',t('Test profile isolation','ทดสอบการแยกโปรไฟล์'));
  test.id = 'isolation-test';
  add('p',t('Checks Wut local storage in this window and available native partition bindings. No third-party site is contacted.',
    'ตรวจพื้นที่จัดเก็บของ Wut ในหน้าต่างนี้ และพาร์ทิชันแอปที่ยืนยันได้ ไม่ส่งคำขอไปยังเว็บภายนอก'));
  const log = add('output','');
  log.id = 'isolation-result';
  log.setAttribute('aria-live','polite');
  const key = 'wut.isolation.v1.'+browser;
  function show(last: string) {log.textContent = t('Last check','ผลล่าสุด')+' • '+last;}
  try { show(localStorage.getItem(key) || 'Not Verified'); } catch { show('Not Verified'); }
  test.onclick = () => {
    const result = new Date().toLocaleString(thai?'th-TH':'en-US')+' · Wut localStorage '+shellCheck()+
      (desktop ? ' · Chromium '+bindings() : '');
    show(result);
    try { localStorage.setItem(key,result); } catch { /* session only */ }
  };
  return panel;
}
