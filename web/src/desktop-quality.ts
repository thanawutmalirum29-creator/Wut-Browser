import { bindQuality, presetOptions, qualityFields, type LocalQuality } from './local-performance';

type DesktopQuality = LocalQuality & {
  muteBackground: boolean; reduceBackground: boolean; saveData: boolean; keepAlive: boolean;
};
type Scope = 'defaults' | 'site' | 'tab';
type State = {
  origin: string; defaults: DesktopQuality; site?: DesktopQuality; tab?: DesktopQuality;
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
      fields.disabled = scope.disabled = false;
    };
    async function refresh(edit?: Edit) {
      const at = ++generation;
      fields.disabled = scope.disabled = true;
      try {
        const result = await quality(tab.value, edit);
        if (at !== generation || !tab.isConnected) return;
        state = result;
        draw();
      } catch {
        if (at !== generation) return;
        state = undefined;
        status.textContent = t('Could not read or save settings. Reopen this panel.', 'อ่านหรือบันทึกการตั้งค่าไม่ได้ กรุณาเปิดแผงใหม่');
      }
    }
    function update(value: DesktopQuality | null) {
      if (state) void refresh({ origin:state.origin, scope:scope.value as Scope, value });
    }
    save.onchange = mute.onchange = reduce.onchange = alive.onchange = () =>
      update({ ...active, saveData:save.checked, muteBackground:mute.checked, reduceBackground:reduce.checked, keepAlive:alive.checked });
    inherit.onclick = () => update(null);
    tab.onchange = () => { state = undefined; void refresh(); };
    scope.onchange = draw;
    panel.ontoggle = () => { if (panel.open) void refresh(); };
    if (panel.open) void refresh();
  };
}
