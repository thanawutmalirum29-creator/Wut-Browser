/** Preferences for local drawing only. Zero means native resolution or uncapped cadence.
 * A requested size is a ceiling, never permission to upscale a smaller backing buffer. */
export const presetNames = ['original', 'high', 'balanced', 'performance', 'battery', 'ultra', 'custom', 'auto'] as const;
export type Preset = typeof presetNames[number];
export const renderSizes = ['native', '1080', '720', '480', '360', '240', '144', 'auto'] as const;
export const frameLimits = ['unlimited', '60', '30', '20', '15', '10', '5', '1', 'auto'] as const;
export interface LocalQuality {
  preset: Preset;
  size: typeof renderSizes[number];
  fps: typeof frameLimits[number];
  reduceEffects: boolean;
}

export const presets: Record<Preset, LocalQuality> = {
  original: { preset: 'original', size: 'native', fps: 'unlimited', reduceEffects: false },
  high: { preset: 'high', size: '1080', fps: '60', reduceEffects: false },
  balanced: { preset: 'balanced', size: '480', fps: '30', reduceEffects: false },
  performance: { preset: 'performance', size: '720', fps: '60', reduceEffects: true },
  battery: { preset: 'battery', size: '360', fps: '15', reduceEffects: true },
  ultra: { preset: 'ultra', size: '144', fps: '5', reduceEffects: true },
  custom: { preset: 'custom', size: 'native', fps: '30', reduceEffects: false },
  auto: { preset: 'auto', size: 'auto', fps: 'auto', reduceEffects: false },
};

export function parseQuality(value: unknown): LocalQuality | undefined {
  if (value === null || typeof value !== 'object') return;
  const { preset, size, fps, reduceEffects } = value as LocalQuality;
  if (!presetNames.includes(preset) || !renderSizes.includes(size) || !frameLimits.includes(fps) ||
    typeof reduceEffects !== 'boolean') return;
  return preset === 'custom' ? { preset, size, fps, reduceEffects } : presets[preset];
}

export function resolveQuality(request: LocalQuality, autoTarget: number) {
  const pressure = autoTarget <= 15;
  return {
    size: request.size === 'auto' ? (pressure ? 240 : 480) : request.size === 'native' ? 0 : Number(request.size),
    fps: request.fps === 'auto' ? autoTarget : request.fps === 'unlimited' ? 0 : Number(request.fps),
    reduceEffects: request.reduceEffects || (pressure && request.preset === 'auto'),
  };
}

type Copy = (en: string, thai: string) => string;
export function presetOptions(t: Copy) {
  const names: Record<Preset, string> = {
    original: t('Original','ดั้งเดิม'), high: t('High Quality','คุณภาพสูง'),
    balanced: t('Balanced','สมดุล'), performance: t('Performance','ประสิทธิภาพ'),
    battery: t('Battery Saver','ประหยัดแบตเตอรี่'), ultra: t('Ultra Low','ต่ำสุด'),
    custom: t('Custom','กำหนดเอง'), auto: t('Auto','อัตโนมัติ'),
  };
  return presetNames.map(key => `<option value="${key}">${names[key]}</option>`).join('');
}

export function qualityFields(t: Copy) {
  const auto = t('Auto', 'อัตโนมัติ');
  return `<label>${t('Render resolution', 'ความละเอียดต้นทาง')}
    <select id="local-resolution">${renderSizes.map(value => `<option value="${value}">${value === 'native' ? t('Native','ดั้งเดิม') : value === 'auto' ? auto : value + 'p'}</option>`).join('')}</select></label>
    <label>${t('Frame rate limit', 'จำกัดเฟรม')}
    <select id="local-fps">${frameLimits.map(value => `<option value="${value}">${value === 'unlimited' ? t('Unlimited','ไม่จำกัด') : value === 'auto' ? auto : value + ' FPS'}</option>`).join('')}</select></label>
    <label><input id="local-effects" type="checkbox">${t('Reduce decorative effects','ลดเอฟเฟกต์ตกแต่ง')}</label>
    <button type="button" id="local-original">${t('Restore Original','คืนค่าดั้งเดิม')}</button>`;
}

export function bindQuality(root: HTMLElement, select: HTMLSelectElement, change: (quality: LocalQuality, restore?: boolean) => void) {
  const size = root.querySelector<HTMLSelectElement>('#local-resolution')!;
  const fps = root.querySelector<HTMLSelectElement>('#local-fps')!;
  const effects = root.querySelector<HTMLInputElement>('#local-effects')!;
  const edit = () => change({ preset: 'custom', size: size.value as LocalQuality['size'],
    fps: fps.value as LocalQuality['fps'], reduceEffects: effects.checked });
  size.onchange = fps.onchange = effects.onchange = edit;
  select.onchange = () => {
    if (select.value === 'custom') edit();
    else change(presets[select.value as Preset]);
  };
  root.querySelector<HTMLButtonElement>('#local-original')!.onclick = () => change(presets.original, true);
  return (value: LocalQuality) => {
    select.value = value.preset;
    size.value = value.size;
    fps.value = value.fps;
    effects.checked = value.reduceEffects;
  };
}
