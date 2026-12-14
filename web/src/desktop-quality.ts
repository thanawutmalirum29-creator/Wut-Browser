import { bindQuality, presetOptions, qualityFields, type LocalQuality } from './local-performance';

type DesktopQuality = LocalQuality & {
  muteBackground: boolean; reduceBackground: boolean; saveData: boolean; keepAlive: boolean;
};
type Scope = 'defaults' | 'site' | 'tab';
type State = {
  origin: string; defaults: DesktopQuality; site?: DesktopQuality; tab?: DesktopQuality;
  device?: {
    mainCPU?: number; mainKB?: number; gpuCPU?: number; free: number;
    battery: boolean; thermal?: string; resident: number; saved: number; deferred: boolean;
  };
  optedIn?: boolean; requested: { height: number; fps: number };
};
type Edit = { origin: string; scope: Scope; value: DesktopQuality | null };
export type QualityBridge = (id: string, edit?: Edit) => Promise<State>;

export function desktopQuality(panel: HTMLDetailsElement, quality: QualityBridge) {
  let signature = '';
  return function render(panes: Map<string, HTMLElement>, focused: string, language: string) {
    const local = [...panes].filter(([, pane]) => pane.dataset.kind === 'desktop');
    panel.hidden = !local.length;
    const next = JSON.stringify([language, focused, local.map(([id, pane]) => [id, pane.dataset.url])]);
    if (next === signature) return;
    signature = next;
    if (!local.length) { panel.replaceChildren(); return; }

    const t = (en: string, thai: string) => language === 'th' ? thai : en;
    panel.innerHTML = `<summary>${t('Local tab performance', 'ประสิทธิภาพแท็บในเครื่อง')}</summary>
      <div class="settings-grid">
        <label>${t('Local tab','แท็บในเครื่อง')}<select id="quality-tab"></select></label>
        <label>${t('Apply to','ใช้กับ')}<select id="quality-scope">
          <option value="tab">${t('This tab','แท็บนี้')}</option>
          <option value="site">${t('Site in this profile','เว็บไซต์ในโปรไฟล์นี้')}</option>
          <option value="defaults">${t('App default','ค่าเริ่มต้นทั้งแอป')}</option>
        </select></label>
      </div>
      <div>
        <p id="local-device"></p>
        <button type="button" id="device-details" aria-expanded="false" aria-controls="device-readings">${t('Device readings', 'ข้อมูลเครื่อง')}</button>
        <div id="device-readings" hidden>
          <p id="local-process" class="hint"></p>
          <button type="button" id="local-refresh">${t('Refresh', 'อัปเดต')}</button>
        </div>
      </div>
      <fieldset class="settings-grid" disabled>
        <label>${t('Preset','โหมด')}<select id="local-preset">${presetOptions(t)}</select></label>
        ${qualityFields(t)}
        <button type="button" id="local-inherit">${t('Remove override','ยกเลิกการตั้งค่าเฉพาะ')}</button>
        <label><input type="checkbox" id="local-data">${t('Save-Data for same-origin media','ขอสื่อขนาดเล็กจากเว็บไซต์เดียวกัน')}</label>
        <label><input type="checkbox" id="local-mute">${t('Mute in background','ปิดเสียงเมื่ออยู่เบื้องหลัง')}</label>
        <label><input type="checkbox" id="local-hidden">${t('Request 1 FPS when hidden','ขอ 1 FPS เมื่อซ่อน')}</label>
        <label><input type="checkbox" id="local-alive">${t('Keep running in background','คงการทำงานในเบื้องหลัง')}</label>
      </fieldset>
      <p id="local-status" role="status"></p>
      <p class="hint">${t('Rendering hints require site support. Data savings depend on the server. Keep running takes precedence over the hidden FPS limit and may affect other tabs in this window.', 'ภาพและเฟรมเป็นคำขอสำหรับเว็บที่รองรับเท่านั้น การประหยัดข้อมูลขึ้นกับเซิร์ฟเวอร์ การคงการทำงานมีลำดับสูงกว่าการลดเฟรมเมื่อซ่อนและอาจมีผลต่อแท็บอื่นในหน้าต่างนี้')}</p>`;
    const tab = panel.querySelector<HTMLSelectElement>('#quality-tab')!;
    const scope = panel.querySelector<HTMLSelectElement>('#quality-scope')!;
    const fields = panel.querySelector('fieldset')!;
    const status = panel.querySelector<HTMLElement>('#local-status')!;
    const device = panel.querySelector<HTMLElement>('#local-device')!;
    const details = panel.querySelector<HTMLElement>('#local-process')!;
    const reload = panel.querySelector<HTMLButtonElement>('#local-refresh')!;
    const inherit = panel.querySelector<HTMLButtonElement>('#local-inherit')!;
    const mute = panel.querySelector<HTMLInputElement>('#local-mute')!;
    const reduce = panel.querySelector<HTMLInputElement>('#local-hidden')!;
    const save = panel.querySelector<HTMLInputElement>('#local-data')!;
    const alive = panel.querySelector<HTMLInputElement>('#local-alive')!;
    local.forEach(([id, pane], index) => {
      tab.add(new Option(`${index + 1} · ${new URL(pane.dataset.url!).origin}`, id));
    });
    if (local.some(([id]) => id === focused)) tab.value = focused;
    let state: State | undefined;
    let active: DesktopQuality;
    let generation = 0;
    const show = bindQuality(panel, panel.querySelector<HTMLSelectElement>('#local-preset')!, (value, restore) => {
      update({ ...value, saveData: !restore && save.checked, muteBackground: !restore && mute.checked,
        reduceBackground: !restore && reduce.checked, keepAlive: !restore && alive.checked });
    });
    const draw = () => {
      if (!state) return;
      active = scope.value === 'defaults' ? state.defaults :
        scope.value === 'site' ? state.site ?? state.defaults : state.tab ?? state.site ?? state.defaults;
      show(active);
      save.checked = active.saveData;
      mute.checked = active.muteBackground;
      reduce.checked = active.reduceBackground;
      reduce.disabled = alive.checked = active.keepAlive;
      inherit.hidden = scope.value === 'defaults' || !state[scope.value as Scope];
      const { height, fps } = state.requested;
      const support = state.optedIn === true ? t('Site opted in, actual rate unknown','เว็บไซต์รับคำขอ ไม่ทราบผลจริง')
        : state.optedIn === false ? t('Site does not accept rendering hints','เว็บไซต์ไม่รองรับคำขอด้านภาพ')
        : t('Site support unknown','ไม่ทราบการรองรับของเว็บไซต์');
      status.textContent = `${t('Selected tab requests','ค่าที่ขอในแท็บนี้')} · ${height ? height + 'p' : t('Native','ดั้งเดิม')} · ${fps || '∞'} FPS · ${support}`;
      const m = state.device;
      const cpu = (value?: number) => value == null ? '—' : value.toFixed(1) + '%';
      if (m) {
        const loaded = t('Loaded local tabs', 'แท็บในเครื่องที่โหลดแล้ว');
        const deferred = m.deferred ? t(' · Loads when shown', ' · โหลดเมื่อแสดงแท็บ') : '';
        device.textContent = `${loaded} ${m.resident} / ${m.saved}${deferred}`;
        if (m.free < .1 || (m.mainCPU ?? 0) >= 85 || (m.gpuCPU ?? 0) >= 85 ||
            m.thermal === 'serious' || m.thermal === 'critical') {
          device.textContent += t(' · ⚠ High resource use', ' · ⚠ ใช้ทรัพยากรสูง');
        }
        const ram = m.mainKB == null ? '—' : (m.mainKB / 1024).toFixed(1) + ' MiB';
        details.textContent = [
          t('Main process', 'กระบวนการหลัก') + ` · RAM ${ram} · CPU ${cpu(m.mainCPU)}`,
          t('GPU process CPU', 'CPU ของกระบวนการ GPU') + ' ' + cpu(m.gpuCPU),
          t('1 core = 100%', '1 คอร์ = 100%'),
          t('Free system RAM', 'RAM ว่างทั้งระบบ') + ' ' + cpu(m.free * 100),
          m.battery ? t('On battery','ใช้แบตเตอรี่') : t('No battery use reported','ระบบไม่ได้รายงานการใช้แบตเตอรี่'),
          t('Thermal status', 'ความร้อน') + ' ' + (m.thermal ?? '—'),
          t('CPU needs two samples at least 4 seconds apart.', 'การวัด CPU ต้องเก็บข้อมูลสองครั้งห่างกันอย่างน้อย 4 วินาที'),
        ].join(' · ');
      }
      fields.disabled = scope.disabled = reload.disabled = false;
    };
    async function refresh(edit?: Edit) {
      const at = ++generation;
      fields.disabled = scope.disabled = reload.disabled = true;
      try {
        const result = await quality(tab.value, edit);
        if (at !== generation || !tab.isConnected) return;
        state = result;
        draw();
      } catch {
        if (at !== generation) return;
        state = undefined;
        details.textContent = device.textContent = '';
        reload.disabled = false;
        status.textContent = t('Could not read or save settings. Reopen this panel.', 'อ่านหรือบันทึกการตั้งค่าไม่ได้ กรุณาเปิดแผงใหม่');
      }
    }
    function update(value: DesktopQuality | null) {
      if (state) void refresh({ origin:state.origin, scope:scope.value as Scope, value });
    }
    save.onchange = mute.onchange = reduce.onchange = alive.onchange = () =>
      update({ ...active, saveData:save.checked, muteBackground:mute.checked, reduceBackground:reduce.checked, keepAlive:alive.checked });
    const toggle = panel.querySelector<HTMLButtonElement>('#device-details')!;
    const readings = panel.querySelector<HTMLElement>('#device-readings')!;
    toggle.onclick = () => {
      readings.hidden = !readings.hidden;
      toggle.setAttribute('aria-expanded', String(!readings.hidden));
      if (!readings.hidden && !reload.disabled) void refresh();
    };
    reload.onclick = () => void refresh();
    inherit.onclick = () => update(null);
    tab.onchange = () => { state = undefined; void refresh(); };
    scope.onchange = draw;
    panel.ontoggle = () => { if (panel.open) void refresh(); };
    if (panel.open) void refresh();
  };
}
