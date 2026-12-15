// Standalone so that the previous launcher can also return to Preview.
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
    const reviewButton = make('button','channel-review');
    const compatibility = make('div','channel-compatibility');
    compatibility.setAttribute('role','status');
    const warnings = make('p','channel-warning');
    status.setAttribute('role','status');
    const modal = make('dialog','channel-confirm'), heading = make('h3'), explain = make('p');
    const accept = make('button','channel-apply'), cancel = make('button','channel-cancel'), actions = make('div');
    actions.className = 'row';
    accept.className = 'primary';
    actions.append(cancel,accept);
    modal.append(heading,explain,warnings,actions);
    row.append(check,reviewButton,change);
    panel.append(title,versions,notes,row,compatibility,status,modal);
    install.after(panel);
    let catalog, review, busy = false;
    const target = () => catalog?.active === 'stable' ? 'preview' : 'stable';
    const name = key => key === 'stable' ? 'Stable' : 'Preview';
    const playing = () => !!document.querySelector('#panes iframe,#panes webview,#panes .pane');
    const message = key => ({
      busy:t('Save your game and close other tabs and Wut windows before switching.','บันทึกเกมแล้วปิดแท็บและหน้าต่าง Wut อื่นก่อนเปลี่ยนรุ่น'),
      schema:t('Cannot confirm compatibility with your saved data. This build is still active.','ยืนยันความเข้ากันได้ของข้อมูลไม่ได้ ยังคงใช้รุ่นเดิม'),
      changed:t('An update is waiting. Review it and check again.','มีรุ่นใหม่รออยู่ ตรวจสอบการอัปเดตแล้วลองอีกครั้ง'),
      integrity:t('Download or verification failed. Your current version is still active.','ดาวน์โหลดหรือตรวจสอบไฟล์ไม่สำเร็จ ยังใช้รุ่นเดิม'),
      unavailable:t('No verified Stable package in this build.','ชุดนี้ยังไม่มีไฟล์ Stable ที่ตรวจสอบแล้ว'),
      ready:t('The listed versions are ready for review.','ตรวจสอบเวอร์ชันที่มีให้เลือกแล้ว'),
      blocked:t('Open this app in a supported browser and allow offline storage.','เปิดในเบราว์เซอร์ที่รองรับและอนุญาตพื้นที่จัดเก็บออฟไลน์')
    })[key] || '';
    function render() {
      title.textContent = t('Update Center','ศูนย์อัปเดต');
      check.textContent = t('Check channels','ตรวจสอบรุ่น');
      reviewButton.textContent = t('Check compatibility','ตรวจความเข้ากันได้');
      reviewButton.hidden = change.hidden = !catalog?.stable;
      check.disabled = reviewButton.disabled = change.disabled = busy;
      if (!catalog) return;
      versions.textContent = ['stable','preview'].map(key => name(key)+' '+(catalog[key]||'—') +
        (catalog.active === key ? t(' (current)',' (กำลังใช้)') : '')).join('   ·   ');
      notes.textContent = t('Preview adds per-screen streaming, automatic capture after input, and optional WUT2 relay pairing. Stable may hide settings and hosts added by Preview.',
        'Preview เพิ่มการรับภาพแยกจอ การขอภาพหลังควบคุม และการจับคู่ WUT2 ผ่าน Relay ส่วน Stable อาจซ่อนโฮสต์และค่าที่เพิ่มใน Preview');
      const label = name(target())+' '+catalog[target()];
      change.textContent = t('Switch to ','เปลี่ยนเป็น ')+label;
      compatibility.replaceChildren();
      warnings.textContent = '';
      if (review) {
        const lines = [
          label+' · '+(review.compatible ? t('Saved data compatible','ข้อมูลที่บันทึกเข้ากันได้') : message('schema')),
          review.cached ? t('Files verified for offline switching','ตรวจไฟล์แล้ว เปลี่ยนรุ่นแบบออฟไลน์ได้') :
            t('Download and verification required','ต้องดาวน์โหลดและตรวจไฟล์'),
          review.protocols.includes('WUT1') ? t('Linux Direct Host · WUT1 over HTTPS','Linux Direct Host · WUT1 ผ่าน HTTPS') :
            t('Host compatibility unknown','ไม่ทราบความเข้ากันได้กับ Host'),
          review.protocols.includes('WUT2') ? t('Android and Desktop · WUT2 needs a compatible Host and an authorized HTTPS relay.',
            'Android และ Desktop · WUT2 ต้องใช้ Host รุ่นที่รองรับและ Relay HTTPS ที่อนุญาต') :
            t('WUT2 relay connections are unavailable or unverified on this channel.',
              'ช่องทางนี้ไม่มี WUT2 ผ่าน Relay หรือยังยืนยันการรองรับไม่ได้'),
        ];
        if (review.counts) {
          const {direct,peer,pending} = review.counts;
          lines.push(t('Saved hosts','โฮสต์ที่บันทึก')+' · WUT1 '+direct+' · WUT2 '+peer+' · '+t('Pending ','รอยืนยัน ')+pending);
          if ((peer && !review.protocols.includes('WUT2')) || pending) {
            warnings.textContent = t('Some connections will be unavailable. Return to Preview to use or finish pairing them.',
              'บางการเชื่อมต่อจะใช้งานไม่ได้ ให้กลับมา Preview เพื่อใช้หรือจับคู่ต่อ');
            lines.push(warnings.textContent);
          }
        }
        for (const line of lines) {
          const p=make('p');
          p.textContent=line;
          compatibility.append(p);
        }
      }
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
        review = undefined;
        const data = await send(reg.active,{type:'WUT_CHANNELS'});
        if (!data?.preview) throw Error();
        catalog = data;
        status.textContent = message(reg.waiting ? 'changed' : !data.stable ? 'unavailable' : manual ? 'ready' : '');
      } catch { status.textContent = message('blocked'); }
      finally { busy = false; render(); }
    }
    check.onclick = () => refresh(true);
    async function reviewChannel(confirm) {
      if (busy || !catalog?.stable) return;
      if (confirm && playing()) { status.textContent = message('busy'); return; }
      busy = true;
      render();
      status.textContent = t('Checking saved data and files…','กำลังตรวจข้อมูลและไฟล์…');
      try {
        const reg=await navigator.serviceWorker.ready;
        const next=await send(reg.active,{type:'WUT_REVIEW_CHANNEL',channel:target(),build:catalog.build});
        if (next?.build!==catalog.build || next.channel!==target()) {
          status.textContent = message(next?.error || 'changed');
          return;
        }
        if (catalog.active==='preview' && typeof window.WutDirect==='function') {
          try { next.counts=await window.WutDirect('protocols',null,'/network/direct-worker.js'); }
          catch { /* Host storage may be blocked. Preserve the schema rejection. */ }
        }
        review=next;
        if (!next.compatible) { status.textContent = message('schema'); return; }
        if (confirm && playing()) { status.textContent=message('busy'); return; }
        if (reg.waiting || reg.installing) { status.textContent=message('changed'); return; }
        status.textContent='';
        if (confirm) modal.showModal();
      } catch { status.textContent=message('blocked'); }
      finally { busy=false; render(); }
    }
    reviewButton.onclick = () => reviewChannel(false);
    change.onclick = () => reviewChannel(true);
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
