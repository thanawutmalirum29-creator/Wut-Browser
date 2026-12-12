export const DISPLAY_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay', 'fullscreen', 'browser'] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number] | 'unknown';
export interface InstallContext {
  displayMode: DisplayMode;
  runningAsApp: boolean;
  legacyStandalone: boolean | null;
  fullscreenElement: boolean;
  installationElsewhere: 'unknown';
}

/** Current presentation signals do not inventory installed apps on the device. */
export function contextFromSignals(modes: readonly string[], legacyStandalone: boolean | null, fullscreenElement: boolean): InstallContext {
  const displayMode = DISPLAY_MODES.find(mode => modes.includes(mode)) ?? 'unknown';
  return { displayMode, runningAsApp: legacyStandalone === true || ['standalone', 'minimal-ui', 'window-controls-overlay'].includes(displayMode),
    legacyStandalone, fullscreenElement, installationElsewhere: 'unknown' };
}

export function readInstallContext(): InstallContext {
  const legacy = (navigator as Navigator & { standalone?: boolean }).standalone;
  return contextFromSignals(DISPLAY_MODES.filter(mode => matchMedia(`(display-mode: ${mode})`).matches),
    typeof legacy === 'boolean' ? legacy : null, document.fullscreenElement !== null);
}

export function observeInstallContext(listener: (context: InstallContext) => void): () => void {
  const queries = DISPLAY_MODES.map(mode => matchMedia(`(display-mode: ${mode})`));
  const update = () => listener(readInstallContext());
  for (const query of queries) query.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  document.addEventListener('visibilitychange', update);
  document.addEventListener('fullscreenchange', update);
  update();
  return () => {
    for (const query of queries) query.removeEventListener('change', update);
    window.removeEventListener('pageshow', update);
    document.removeEventListener('visibilitychange', update);
    document.removeEventListener('fullscreenchange', update);
  };
}
