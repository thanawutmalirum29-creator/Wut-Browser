// Shared by the bundled launcher and the pinned rollback version.
(() => {
  if (!['https:', 'http:'].includes(location.protocol) || window !== top ||
      !isSecureContext || !('serviceWorker' in navigator)) return;
  function mount() {
    const install = document.getElementById('install-panel');
    if (!install || document.getElementById('update-center')) return;
    const t = (en, th) => document.documentElement.lang === 'th' ? th : en;
    const make = (type, id) => {
      const el = document.createElement(type);
      if (id) el.id = id;
      if (type === 'button') el.type = 'button';
      return el;
    };
    const panel = make('section','update-center');
    panel.className = 'panel';
    const title = make('h3'), versions = make('p','channel-versions'), notes = make('p'), row = make('div');
    row.className = 'row';
    const check = make('button','channel-check'), change = make('button','channel-switch');
    change.className = 'primary';
    const status = make('p','channel-status');
    status.setAttribute('role','status');
    const modal = make('dialog','channel-confirm'), heading = make('h3'), explain = make('p');
    const accept = make('button','channel-apply'), cancel = make('button','channel-cancel'), actions = make('div');
    actions.className = 'row';
    accept.className = 'primary';
    actions.append(cancel,accept);
    modal.append(heading,explain,actions);
    row.append(check,change);
    panel.append(title,versions,notes,row,status,modal);
    install.after(panel);
    let catalog, busy = false;
    const target = () => catalog?.active === 'stable' ? 'preview' : 'stable';
    const published = () => catalog?.releaseChannel === 'stable';
    const name = key => published()
      ? key === 'stable' ? t('Previous Stable', 'Stable รุ่นก่อน') : 'Stable'
      : key === 'stable' ? 'Stable' : 'Preview';
    const playing = () => !!document.querySelector('#panes iframe,#panes webview,#panes .pane');
    const message = key => ({
      busy:t('Save your game and close other tabs and Wut windows before switching.','บันทึกเกมแล้วปิดแท็บและหน้าต่าง Wut อื่นก่อนเปลี่ยนรุ่น'),
      schema:t('Cannot confirm compatibility with your saved data. This build is still active.','ยืนยันความเข้ากันได้ของข้อมูลไม่ได้ ยังคงใช้รุ่นเดิม'),
      changed:t('An update is waiting. Review it and check again.','มีรุ่นใหม่รออยู่ ตรวจสอบการอัปเดตแล้วลองอีกครั้ง'),
      integrity:t('Download or verification failed. Your current version is still active.','ดาวน์โหลดหรือตรวจสอบไฟล์ไม่สำเร็จ ยังใช้รุ่นเดิม'),
      unavailable:published()
        ? t('No previous release is available.','ไม่มีรุ่นก่อนหน้าที่พร้อมใช้งาน')
        : t('No verified Stable package in this build.','ชุดนี้ยังไม่มีไฟล์ Stable ที่ตรวจสอบแล้ว'),
      ready:t('The listed versions are ready for review.','ตรวจสอบเวอร์ชันที่มีให้เลือกแล้ว'),
      blocked:t('Open this app in a supported browser and allow offline storage.','เปิดในเบราว์เซอร์ที่รองรับและอนุญาตพื้นที่จัดเก็บออฟไลน์')
    })[key] || '';
    function render() {
      title.textContent = t('Update Center','ศูนย์อัปเดต');
      check.textContent = t('Check channels','ตรวจสอบรุ่น');
      change.hidden = !catalog?.stable;
      check.disabled = change.disabled = busy;
      if (!catalog) return;
      versions.textContent = ['stable','preview'].map(key => name(key)+' '+(catalog[key]||'—') +
        (catalog.active === key ? t(' (current)',' (กำลังใช้)') : '')).join('   ·   ');
      notes.textContent = published()
        ? t('You can return to the previous Stable version. It may hide newer settings and hosts.',
            'คุณกลับไปใช้ Stable รุ่นก่อนได้ รุ่นก่อนอาจไม่แสดงการตั้งค่าหรือโฮสต์ที่เพิ่มในรุ่นใหม่')
        : t('Stable is the released version. Preview adds adjustable streaming, Auto Fit and optional WUT2 relay pairing. Earlier versions may hide newer settings and hosts.',
        'Stable คือรุ่นเผยแพร่แล้ว Preview เพิ่มการปรับการรับภาพ Auto Fit และการจับคู่ WUT2 ผ่าน Relay ที่เลือกเอง รุ่นเก่าอาจไม่แสดงค่าหรือโฮสต์รุ่นใหม่');
      const label = name(target())+' '+catalog[target()];
      change.textContent = t('Switch to ','เปลี่ยนเป็น ')+label;
      heading.textContent = change.textContent;
      explain.textContent = t('Wut will check the files and data format, then reload this window. Profiles, history, host permissions and the installed app stay on this origin.',
        'ระบบจะตรวจไฟล์และรูปแบบข้อมูล แล้วโหลดหน้าต่างนี้ใหม่ โปรไฟล์ ประวัติ สิทธิ์โฮสต์ และแอปที่ติดตั้งอยู่ยังใช้เว็บไซต์เดิม');
      accept.textContent = t('Confirm and reload','ยืนยันและโหลดใหม่');
      cancel.textContent = t('Cancel','ยกเลิก');
    }
    new MutationObserver(render).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    function send(worker,data) {
      return new Promise((resolve,reject)=>{
        const pair = new MessageChannel();
        const timer = setTimeout(()=>{pair.port1.close();reject(Error('blocked'));},60000);
        pair.port1.onmessage = event => {
          clearTimeout(timer);
          pair.port1.close();
          resolve(event.data);
        };
        worker.postMessage(data,[pair.port2]);
      });
    }
    async function refresh(manual) {
      if (busy) return;
      busy = true;
      render();
      try {
        const reg = await navigator.serviceWorker.ready;
        if (manual) await reg.update();
        const data = await send(reg.active,{type:'WUT_CHANNELS'});
        if (!data?.preview) throw Error();
        catalog = data;
        status.textContent = message(reg.waiting ? 'changed' : !data.stable ? 'unavailable' : manual ? 'ready' : '');
      } catch { status.textContent = message('blocked'); }
      finally { busy = false; render(); }
    }
    check.onclick = () => refresh(true);
    change.onclick = () => {
      if (playing()) { status.textContent = message('busy'); return; }
      if (!busy && catalog?.stable) modal.showModal();
    };
    cancel.onclick = () => modal.close();
    accept.onclick = async event => {
      if (!event.isTrusted || !modal.open || busy) return;
      if (playing()) { modal.close(); status.textContent = message('busy'); return; }
      busy = accept.disabled = cancel.disabled = true;
      modal.oncancel = event => event.preventDefault();
      explain.textContent = t('Verifying files and local data…','กำลังตรวจไฟล์และข้อมูลในเครื่อง…');
      try {
        const reg = await navigator.serviceWorker.ready;
        const result = await send(reg.active,{type:'WUT_CHOOSE_CHANNEL',channel:target(),build:catalog.build});
        if (result.ok) { location.reload(); return; }
        status.textContent = message(result.error);
      } catch { status.textContent = message('blocked'); }
      modal.oncancel = null;
      busy = accept.disabled = cancel.disabled = false;
      modal.close();
      render();
    };
    void refresh(false);
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded',mount,{once:true});
  else if (document.getElementById('install-panel')) mount();
  else addEventListener('DOMContentLoaded',mount,{once:true});
})();
