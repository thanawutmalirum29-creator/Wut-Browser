import '../../app/src/main/assets/cloud/editor.js';
import '../../app/src/main/assets/cloud/direct-client.js';
import '../../app/src/main/assets/cloud/keyboard.js';
import './style.css';
import { privacyPanel } from './privacy';
import './page-fit';
import { setupDelivery } from './update-center';
import './library/navigation.css';
import './runtime-launcher.css';
import { bindCloudPlay } from './cloud-play';
import './app-shell.css';
import { adPreference, bindBrowserTabs, desktop, supportsLocal, useScannerSite } from './browser-tabs';
import { desktopQuality } from './desktop-quality';
import './browser-tabs.css';
import './android-shell.css';
import './app-layout.css';
import { workspacePanel, removeFromWorkspaces } from './workspaces';
import { hasReceiver, nativeWorkspace, receiverAddress } from './native-workspace';
import { arrange, splitControls } from './split-view';
import { floatingTabs } from './floating-tabs';
import { addGameScreen, addScreenLabel } from './add-game-screen';
import { appPlayer, saveAppTab, forgetAppTab, savedAppTabs, type GameTab } from './shared-apps';
import { savedGames, gameAddress, forgetGame, rememberGame } from './game-tabs';
import { pictureControls } from './stream-quality';
import { caption, moveTab, restoreOrder, saveOrder, tabName } from './tab-identity';
import { roomActions, setLocalSize } from './room-actions';
import { initialProfile, observeProfiles, profileList, saveProfile, selectProfile } from './profiles';
import { createLauncherStore, validateUrl } from './model';
import { APP_VERSION, createPwaController } from './pwa';
import { copy, type CopyKey, type Language } from './i18n';
import type { DiagnosticController } from './diagnostics/panel';
import type { LocalLibraryController } from './library';
import { isOrbitSave } from './runtime/session';
import './game-shell.css';

declare const __DESKTOP_VERSION__: string;
declare const __LOCAL_RUNTIME_LAB_PATH__: string;
const REPO = 'https://github.com/thanawutmalirum29-creator/Wut-Browser';
// Never copy a code, grant, referrer or host ID to the scanner origin.
const scanner = 'href="https://wut-scan-qr.thanawutmalirum29.workers.dev/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"';
let profiles = profileList();
let activeId = initialProfile(profiles);
// The existing IndexedDB row always wins over this seed on upgrade.
let store = createLauncherStore(activeId, desktop ? undefined : {lang:'th', theme:'dark', performance:'auto'});
const toolsKey = 'wut.launcher.web-tools.v1';
let appLayout = !desktop;
try { if (localStorage.getItem(toolsKey) === '1') appLayout = false; } catch { /* Session only. */ }
document.body.classList.toggle('app-layout', appLayout);
const pwa = createPwaController();
type Card = (typeof store.state.cards)[number];
type View = 'home' | 'library' | 'localFiles' | 'history' | 'workspace' | 'settings' | 'diagnostics' | 'runtime' | 'runtimeLab';
let view: View = 'home';
let filter: 'all' | 'favorites' = 'all';
let shown = 24;
let dismissedUpdate = false;
let nativeFullscreen = false;
let cardsSignature = '';
let historySignature = '';
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let dragId: string | null = null;
let lastFocus: HTMLElement | null = null;
let diagnosticPanel: DiagnosticController | null = null;
let localLibraryPanel: LocalLibraryController | null = null;
let localLibraryLoading: Promise<void> | null = null;
let ownedRuntime: HTMLIFrameElement | null = null;
let ownedRuntimeLab: HTMLIFrameElement | null = null;
let ownedRuntimeLabState: 'idle' | 'loading' | 'failed' | 'ready' = 'idle';
let dialogAction: ((form: FormData) => void | Promise<void>) | null = null;
let panes = new Map<string, HTMLElement>();
let focusedPane = '';
const sessions = new Map([[activeId, { store, panes, focusedPane }]]);
let profileSignature = '';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
interface BatteryState extends EventTarget { level: number; charging: boolean }
let battery: BatteryState | undefined;
let batteryRequested = false;
const t = (key: CopyKey): string => copy[(store.state.settings.lang || 'th') as Language][key];
const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing UI element: ${selector}`);
  return element;
};
const text = (key: CopyKey, tag = 'span', attrs = '') => `<${tag} data-i18n="${key}" ${attrs}>${esc(t(key))}</${tag}>`;
const option = (value: string, key: CopyKey) => `<option value="${value}" data-i18n="${key}">${esc(t(key))}</option>`;
const glyph = (path: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const compactNav: Partial<Record<View,CopyKey>> = { home: 'shortHome', library: 'shortLibrary', localFiles: 'shortFiles', history: 'shortHistory', workspace: 'shortWorkspace' };
const nav = (id: View, key: CopyKey, icon: string) => `<button class="nav-button" data-nav="${id}" aria-current="${id === 'home' ? 'page' : 'false'}"><span class="nav-symbol" aria-hidden="true">${glyph(icon)}</span>${text(key,'span','class="nav-label"')}${text(compactNav[id] ?? key,'span','class="nav-short" aria-hidden="true"')}</button>`;

const gearPath = 'M10 2h4l.7 3 2 .9 3-1 2 3.5-2.2 2.1v3l2.2 2.1-2 3.5-3-1-2 .9-.7 3h-4l-.7-3-2-.9-3 1-2-3.5 2.2-2.1v-3L2.3 8.4l2-3.5 3 1 2-.9zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0';
const gridIcon = glyph('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z');
const qualityIcon = glyph('M7 19h11a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12-1A5 5 0 0 0 7 19Z')+'<span class="quality-value">—</span>';
const closeIcon = glyph('M6 6l12 12M18 6 6 18');
const wolfIcon = glyph('M3 3l5 3 4-1 4 1 5-3-1 8 1 4-4 1-5 6-5-6-4-1 1-4z M7 11l2 1m8-1-2 1m-5 4 2 1 2-1');
const wutMark = '<svg class="wut-sigil" viewBox="0 0 48 40" fill="currentColor" aria-hidden="true"><path d="M1 7h9l6 20 5-14h6l5 14 6-20h9L36 37h-8l-4-12-4 12h-8Z"/><path fill="var(--violet)" d="M22 2h8l-3 6h-8z"/></svg>';
const monitorIcon = glyph('M3 4h18v13H3z M8 21h8 M12 17v4 M12 4v13');
const scanIcon = glyph('M3 9V4q0-1 1-1h5m6 0h5q1 0 1 1v5m0 6v5q0 1-1 1h-5m-6 0H4q-1 0-1-1v-5M4 12h16');
const appIcon = glyph('M7 6h10q3 0 4 5l1 6q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-6q1-5 4-5zM6 10h4M8 8v4m7-2h.1m2.9 2h.1');
const menuItem = (id: string, title: CopyKey, path: string) =>
  `<button type="button" data-menu="${id}">${glyph(path)}${text(title)}</button>`;
$('#app').innerHTML = `<div class="shell" data-view="home">
  <aside class="rail" aria-label="Wut Browser">
    <a class="brand" href="#home" data-home><img class="brand-mark" src="/icons/icon.svg" alt="" width="42" height="42"><span><strong>WUT</strong><small>BROWSER · ${desktop ? 'DESKTOP' : 'WEB'}</small></span></a>
    <nav aria-label="Main navigation">${nav('home', 'home','M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z')}${nav('library', 'library','M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z')}${nav('localFiles', 'localFiles','M2.5 6a2 2 0 0 1 2-2H10l2 3h7.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z M3 10h18')}${nav('history', 'history','M3 5v5h5 M3.2 10a9 9 0 1 1 1 7 M12 7v5l3 2')}${nav('workspace', 'workspace','M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM12 3v18')}${nav('settings', 'settings','M3 7h8m4 0h6M3 17h5m4 0h9 M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M12 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0')}<button class="nav-button" id="open-menu" aria-haspopup="dialog"><span class="nav-symbol">${glyph('M4 6h16M4 12h16M4 18h16')}</span>${text('menuLabel','span','class="nav-label"')}${text('menuLabel','span','class="nav-short" aria-hidden="true"')}</button></nav>
    <div class="rail-bottom"><small><span class="local-dot"></span>${text('local')}</small>${text('localHint', 'p', 'class="hint"')}</div>
  </aside>
  <div class="main-wrap">
    <header class="topbar"><div class="app-title"><img class="brand-mark mobile-brand" src="/icons/icon.svg" alt="" width="32" height="32"><strong class="mobile-brand">WUT BROWSER</strong><div id="section-name">${esc(t('home'))}</div></div>
      <div class="top-actions"><span class="version">${desktop ? esc(__DESKTOP_VERSION__) + ' · Desktop' : esc(APP_VERSION) + ' · ' + text('edition')}</span><button class="icon" id="theme-toggle" aria-label="${esc(t('theme'))}">${glyph('M20 14a8.8 8.8 0 0 1-10-11A9 9 0 1 0 20 14Z')}</button><button class="icon" id="fullscreen" aria-label="${esc(t('fullscreen'))}">${glyph('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5')}</button><button id="install-top" class="quiet" hidden>${text('install')}</button></div>
    </header>
    <div class="profiles" data-views="home library history workspace settings">
      ${text('profileScope','p','class="app-profile-scope"')}
      <div id="profile-tabs" role="tablist"></div>
      <button id="new-profile" class="icon">${text('addProfile')}${glyph('M12 5v14M5 12h14')}</button>
      <button id="edit-profile" class="icon quiet">${text('renameProfile')}${glyph('m15 5 4 4 M4 16 17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1Z')}</button>
      <label class="sr-only" for="compute-source" data-i18n="compute"></label>
      <select id="compute-source">
        <option value="local">Local</option>
        <option value="auto">Auto Cloud</option>
        ${option('external', 'externalTab')}
      </select>
    </div>
    <div class="update-banner" id="update-banner" role="status" hidden>${text('updateReady')}<div class="row"><button class="primary" data-update>${text('updateNow')}</button><button class="quiet" id="update-later">${text('later')}</button></div></div>
    <main id="main" tabindex="-1">
      <div id="storage-warning" class="notice warning" role="alert" hidden><strong data-i18n="storageBlocked"></strong>${text('storageExplain', 'p')}<p id="storage-error" class="error"></p></div>
      <p id="offline-notice" class="notice warning" role="status" hidden data-i18n="offline"></p>
      <section class="launch-pad" data-views="home workspace">
        ${text('home','h1','class="sr-only"')}
        <div class="home-hub">
          <h2>${wutMark}${text('gameHub')}</h2>
          <button type="button" id="home-play">${appIcon}${text('playWolves')}</button>
          <button type="button" id="home-screens">${monitorIcon}${text('splitLabel')}<b></b></button>
          <button type="button" id="home-layouts">${gridIcon}${text('workspaces')}</button>
        </div>
        <form id="address-form">
          <label class="sr-only" for="address" data-i18n="address"></label>
          <div class="address-box"><span class="address-symbol">${glyph('M19 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M17 16l5 5')}</span>
            <button class="tab-action icon quiet" type="button" data-page="back">${glyph('M20 12H4 M12 4l-8 8 8 8')}${text('tabBack','span','class="sr-only"')}</button>
            <button class="tab-action icon quiet" type="button" data-page="forward">${glyph('M4 12H20 M12 4l8 8-8 8')}${text('tabForward','span','class="sr-only"')}</button>
            <button class="tab-action icon quiet" type="button" data-page="reload">${glyph('M4 12a8 8 0 1 1 3 6 M4 4v8h8')}${text('tabReload','span','class="sr-only"')}</button>
            <span class="site-status">${glyph('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20M12 2Q4 12 12 22Q20 12 12 2')}</span>
            <input id="address" name="url" type="text" inputmode="url" autocomplete="url" spellcheck="false" maxlength="2048" placeholder="${esc(t('addressPlaceholder'))}">
            <button type="button" class="icon quiet" id="toolbar-settings" aria-haspopup="dialog">${glyph(gearPath)}${text('settingsUpdates','span','class="sr-only"')}</button>
            <button id="live-quality" type="button" hidden>${qualityIcon}</button>
            <button id="cancel-address" type="button" class="icon quiet">${closeIcon}${text('cancel','span','class="sr-only"')}</button>
            <kbd aria-hidden="true">/</kbd><button type="button" id="save-address" class="icon quiet">${glyph('M6 3h12v18l-6-4-6 4Z M12 7v6M9 10h6')}${text('save','span','class="sr-only"')}</button>
            <button type="submit" class="icon primary">${glyph('M5 12h14m-6-6 6 6-6 6')}${text('open','span','class="sr-only"')}</button>
          </div>
        </form>
        <p id="address-error" class="error" role="alert"></p>
        <div class="quick-games" role="group" aria-labelledby="play-options">
        ${text('playOptions','h2','id="play-options" class="sr-only"')}
        <div id="cloud-shade" hidden></div>
        <div class="cloud-tile">
        <button id="scan-now" type="button">
          ${glyph('M3 9V3h6v6zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v2M15 21h2M21 21h.1')}
          ${text('scanNow')}
        </button>
        <details id="cloud-play">
          <summary>
            <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
              <path d="M9 25h14a7 7 0 0 0 1-14 9 9 0 0 0-17 2A6.1 6.1 0 0 0 9 25Z"/>
              <path d="m14 12 6 4-6 4Z" fill="currentColor"/>
            </svg>
            <span class="planet" aria-hidden="true"><i></i></span>
            <span>${text('cloudTitle','strong')}<small id="cloud-mode"></small></span>
            <button id="close-cloud" class="icon quiet" type="button">${closeIcon}${text('closePanel','span','class="sr-only"')}</button>
          </summary>
          <div class="cloud-body">
            <div id="direct-status" role="status"></div>
            <div id="direct-saved"></div>
            <div id="paired-games" class="app-links"></div>
            <div class="ready-actions" hidden>
              <button type="button" class="primary" id="play-now"></button>
              <button type="button" id="host-apps-now" hidden>${text('hostApps')}</button>
              <button type="button" id="test-host" hidden>${text('testHost')}</button>
            </div>
            <div class="pair-tools">
              <button type="button" class="primary" id="direct-camera">${text('camera')}</button>
              <button type="button" id="direct-qr">${text('directQR')}</button>
            </div>
            <input type="file" hidden id="direct-image" accept="image/png,image/jpeg,image/webp">
            <details id="manual-pair">
              <summary>${text('directAdd')}</summary>
              <div class="cloud-controls">
                <input id="direct-code" aria-label="WUT1 / WUT2" type="password" autocomplete="off" autocapitalize="off" maxlength="1205" spellcheck="false" placeholder="WUT1.… / WUT2.…" dir="ltr">
                <button type="button" class="primary" id="direct-connect">${text('directConnect')}</button>
              </div>
            </details>
            ${desktop ? '' : `<details id="peer-settings"><summary>${text('relayAdvanced')}</summary>
              <label for="peer-relay">${text('relayTrusted')}</label>
              <input id="peer-relay" type="url" spellcheck="false" autocomplete="off" maxlength="261" placeholder="https://relay.example.org">
              <p class="hint">${text('relayScope')}</p></details>`}
            ${useScannerSite ? `<div id="scanner-help">
              <a class="button quiet" ${scanner}>${text('scannerLink')}</a>
              ${text('scannerHint','p','class="hint"')}
            </div>` : ''}
            <section id="direct-report" hidden>
              <button type="button" id="show-report" aria-expanded="false" aria-controls="report-body">${text('diagnoseHost')}</button>
              <div id="report-body" hidden><small></small>
              <ol></ol>
              <div class="row">
                <button type="button" id="direct-retry">${text('recheck')}</button>
                <button type="button" id="copy-report">${text('copyReport')}</button>
                <output></output>
              </div>
              <textarea readonly hidden aria-label="Connection report"></textarea>
              </div>
            </section>
            <div id="host-installer" hidden>
              <button id="show-installer" type="button" aria-expanded="false" aria-controls="installer-body">${text('hostInstall')}</button>
              <div id="installer-body" hidden>
                <p>${text('hostUpgrade')} <code>wut update</code></p>
                <p>${text('hostInstallInfo')}</p>
                <textarea readonly rows="4" aria-label="Install Wut Cloud Host"></textarea>
                <button type="button" id="copy-install">${text('copyInstall')}</button>
              </div>
            </div>
            <p id="cloud-status" role="status"></p>
            <div class="cloud-controls">
              <button type="button" class="quiet" id="use-auto">${text('useAuto')}</button>
              <button type="button" class="quiet" id="show-legacy" aria-expanded="false" aria-controls="legacy-play">${text('legacyPlay')}</button>
            </div>
            <div hidden id="legacy-play">
            ${text('cloudIntro','p')}
            ${text('cloudHost','label','for="cloud-host"')}
            <div class="cloud-controls">
              <input id="cloud-host" inputmode="url" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" dir="ltr" placeholder="https://" aria-describedby="cloud-help cloud-error cloud-target">
              <a class="button primary" id="cloud-launch" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-disabled="true">${text('cloudLaunch')}${glyph('M6 18 18 6H8m10 0v10')}</a>
            </div>
            <p id="cloud-error" class="error" role="alert" hidden data-i18n="cloudInvalid"></p>
            <output id="cloud-target" for="cloud-host" dir="ltr"></output>
            <div id="cloud-saved" hidden>
              ${text('cloudRecent', 'small')}
              <button type="button" id="cloud-reuse" dir="ltr"></button>
              <button type="button" id="cloud-forget" class="quiet" data-i18n="cloudForget"></button>
            </div>
            ${text('cloudStorageError','p','class="error" role="alert" id="cloud-storage-error" hidden')}
            ${text('cloudHelp','p','class="hint" id="cloud-help"')}
            ${text('cloudNeedsRtc','p','id="cloud-rtc" class="notice warning" hidden')}
            </div>
          </div>
        </details>
        </div>
        <button type="button" class="quick-tile" id="host-apps-home">
          ${glyph('M7 6h10q3 0 4 5l1 6q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-6q1-5 4-5zM6 10h4M8 8v4m7-2h.1m2.9 2h.1')}
          ${text('hostApps','strong')}
        </button>
        <button type="button" class="quick-tile" id="native-home">
          ${glyph('M3 4h18v12H3z M12 16v4 M8 20h8 M8 8v4 M6 10h4 M15 11h.01 M17 9h.01')}
          <strong>Android · Native</strong>
        </button>
        <button class="quick-tile" id="open-owned-runtime">
          <span class="tile-art orbit" aria-hidden="true"><i></i></span>
          ${glyph('M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M9 7C3 10 1 15 3 18s8 2 13-2 7-8 5-10c-1-1-3-1-5-1 M6 6h.01 M19 20h.01')}
          <span><strong>Orbit Catch</strong>${text('localGame','small')}</span>
        </button>
        <button class="quick-tile" id="open-local-runtime-lab">
          <span class="tile-art layers" aria-hidden="true"><i></i></span>
          ${glyph('M8 3h8 M10 3v7L4 19a1.4 1.4 0 0 0 1.4 2h13.2a1.4 1.4 0 0 0 1.4-2l-6-9V3 M7 15h10')}
          <span id="runtime-lab-entry"><strong>Runtime Lab</strong>${text('localLab','small')}</span>
        </button>
        </div>
      </section>
      <section data-views="home library" id="saved-section">
        <div class="section-heading"><div>${text('yourSites', 'h2')}${text('yourSitesHint', 'p')}</div><button id="add-site">${glyph('M12 5v14M5 12h14')} ${text('add')}</button></div>
        <div class="row filter-row"><button class="quiet" data-filter="all" aria-pressed="true">${text('all')}</button><button class="quiet" data-filter="favorites" aria-pressed="false">${glyph('M12 3l2.8 5.8L21 10l-4.5 4.4 1 6.1L12 17.6l-5.5 2.9 1-6.1L3 10l6.2-1.2Z')} ${text('favorites')}</button><small id="card-count"></small></div>
        <div class="site-list"><div id="cards" class="cards"></div><div id="cards-empty" class="empty" hidden data-i18n="empty"></div><button id="show-more" class="quiet" hidden>${text('showMore')}</button></div>
        <div class="notice"><strong data-i18n="externalTitle"></strong>${text('externalBody', 'p')}</div>
      </section>
      <section data-views="history" hidden><div class="section-heading"><div>${text('history', 'h2')}${text('historyHint', 'p')}</div><button id="clear-history" class="quiet">${text('clearHistory')}</button></div><div class="panel"><ol id="history-list" class="history-list"></ol><p id="history-empty" class="empty" data-i18n="emptyHistory"></p></div></section>
      <section id="workspace-view" data-views="workspace" hidden><div class="section-heading"><div>${text('workspace', 'h2')}${text('workspaceHint', 'p')}</div><button type="button" id="deck-menu" aria-haspopup="dialog">${wutMark}${text('menuLabel','span','class="sr-only"')}</button>
        <div id="pane-tabs" class="row" hidden></div>
        <div class="tab-tools">
          <button type="button" id="change-size" class="icon">${glyph('M3 4h18v16H3zM6 12V7h5M18 12v5h-5')}${text('screenSize','span','class="sr-only"')}</button>
          <button id="all-live" type="button" hidden>${gridIcon}${text('allScreens')}<b></b></button>
          <button type="button" id="pick-layout" class="icon" aria-haspopup="dialog">${monitorIcon}${text('splitLabel')}</button>
          <button id="floating-screen" class="icon" hidden>${glyph('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0')}</button>
          <button id="new-tab" class="icon primary">${glyph('M12 5v14M5 12h14')}${text('newTab','span','class="sr-only"')}</button>
          <button id="exit-tabs" class="icon">${closeIcon}${text('exitFullscreen','span','class="sr-only"')}</button>
          <button id="choose-pane" class="icon">${glyph('M6 3h12v18l-6-4-6 4Z')}${text('chooseSite','span','class="sr-only"')}</button>
          <button id="open-playground" class="icon">${glyph('M8 3h8M10 3v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M7 15h10')}${text('playground','span','class="sr-only"')}</button>
        </div>
      </div><div class="workspace">
        <div id="start-shortcuts" hidden>
          <div>
            <header class="game-title"><div>${wutMark}<span>WUT BROWSER</span></div>
              <button type="button" id="start-profile">${glyph('M12 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M4 21a8 7 0 0 1 16 0')}<span></span></button>
            </header>
            <div class="game-heading">${text('gameHub','h2')}<span>${esc(APP_VERSION)}</span></div>
            <button id="start-wolves" type="button">${wolfIcon}<span>${text('playWolves','strong')}<small id="start-destination"></small></span>${glyph('M9 5l7 7-7 7')}</button>
            <div id="start-games" class="app-links"></div>
            <button id="start-new" type="button">${glyph('M12 5v14M5 12h14')}${text('newTab')}</button>
            <button id="start-library" type="button">${glyph('M4 5h6v15H4z M13 5l5-1 3 15-5 1z')}${text('gameLibrary')}</button>
            <button id="start-scan" type="button">${scanIcon}${text('scanNow')}</button>
            <button id="start-apps" type="button">${appIcon}${text('hostApps')}</button>
            <button id="start-cloud" type="button">${glyph('M7 19h11a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12-1A5 5 0 0 0 7 19Z')}${text('cloudTitle')}</button>
            <button id="start-config" type="button">${glyph(gearPath)}${text('settingsUpdates')}</button>
          </div>
        </div>
        <p id="workspace-empty" class="empty" data-i18n="workspaceEmpty"></p><div id="panes" class="panes"></div></div></section>
      <section data-views="settings" id="preference-page" hidden>
        <nav class="settings-index">
          <button data-jump="privacy-settings">${text('privacyShort')}</button>
          <button data-jump="display-settings">${text('displayShort')}</button>
          <button data-jump="install-panel">${text('updatesShort')}</button>
          <button data-jump="data-settings">${text('dataShort')}</button>
        </nav>
        <div class="section-heading"><div>${text('settings', 'h2')}${text('settingsHint', 'p')}</div></div>
        <div class="panel" id="privacy-settings">
          <button id="open-isolation">${text('isolationTitle')}</button>
          <label class="ad-control">${text('blockAds')}<input type="checkbox" role="switch" id="block-ads" checked disabled></label>
          ${text(desktop ? 'filterDesktop' : 'filterWeb', 'p', 'class="hint"')}
        </div>
        <div class="panel" id="delivery-settings">
          <div class="install-heading"><h3>Wut Update Center</h3><small class="install-version"></small></div>
          <label class="row"><input type="checkbox"><span></span></label>
          <p class="hint"></p>
          <div class="row"><button id="profile-update"></button><button id="profile-restore" class="quiet" hidden></button></div>
          <output role="status"></output>
        </div>
        <details class="panel fold" id="desktop-quality" hidden></details>
        <div class="panel" id="window-sharing" hidden>
          ${text('windowSharing', 'h3')}${text('windowSharingHint', 'p', 'class="hint"')}
          <div class="row"><button id="share-sample">${text('windowSample')}</button>
            <button class="quiet" id="share-linux" hidden>${text('windowLinux')}</button>
            <button id="stop-linux" hidden>${text('windowStop')}</button></div>
          <output role="status"></output>
        </div>
        <div class="panel" id="desktop-settings" hidden>
          <h3>Wut Desktop · ${esc(__DESKTOP_VERSION__)}</h3>
          <label class="row"><input type="checkbox" id="share-host" role="switch">Cloud Host <output id="host-status"></output></label>
          ${text('sharingHint', 'p', 'class="hint"')}
          <div class="row"><button id="desktop-update">${text('checkUpdate')}</button><output id="desktop-result"></output></div>
        </div>
        <div class="panel settings-grid" id="display-settings"><div class="field"><label for="language" data-i18n="language"></label><select id="language"><option value="th">ไทย</option><option value="en">English</option></select></div>
          <div class="field" ${desktop ? 'hidden' : ''}>
            <label for="input-method" data-i18n="inputMethod"></label>
            <select id="input-method"><option value="wut">Wut Keyboard</option>${option('system','inputSystem')}</select>
          </div>
          <div class="field"><label for="theme" data-i18n="theme"></label><select id="theme">${option('system','system')}${option('dark','dark')}${option('light','light')}</select></div><div class="field"><label for="performance" data-i18n="performance"></label><select id="performance">${option('auto','auto')}${option('battery','batterySaver')}${option('balanced','balanced')}${option('performance','performanceMode')}</select><small>${text('effects')} · <strong id="metric-effects" role="status"></strong></small>${text('performanceHint','small')}</div><div class="field"><label data-i18n="savedLabel"></label><p id="saved-count"></p>${text('noExternalControl','small')}</div></div>
        <details class="panel fold">${text('capabilitiesTitle','summary')}<div id="monitor-stream" ${desktop?'hidden':''}><strong></strong><p></p><button type="button">${text('quality')}</button></div><dl class="metrics"><div class="metric">${text('hardware','dt')}<dd id="metric-cores"></dd></div><div class="metric">${text('deviceMemory','dt')}<dd id="metric-memory"></dd></div><div class="metric">${text('visibility','dt')}<dd id="metric-visibility"></dd></div><div class="metric">${text('battery','dt')}<dd id="metric-battery"></dd></div></dl>${text('performanceLimit','p','class="hint"')}</details>
        <div class="panel" id="install-panel"><div class="install-heading">${text('pwaTitle','h3')}<span class="install-version">${desktop ? esc(__DESKTOP_VERSION__) + ' · Desktop' : esc(APP_VERSION) + ' · ' + text('edition')}</span></div><p id="install-context" role="status"></p><p id="install-reported" class="hint" hidden data-i18n="installReported"></p><p id="pwa-status" class="hint"></p><div class="row pwa-actions"><button id="install-settings" hidden>${text('install')}</button><button id="check-update">${text('checkUpdate')}</button><button data-update id="apply-update" hidden>${text('updateNow')}</button></div>${text('installUnknown','p','class="hint"')}<details id="apple-install-help"><summary data-i18n="appleInstallTitle"></summary><ol class="help-list"><li data-i18n="appleInstallOpen"></li><li data-i18n="appleInstallShare"></li><li data-i18n="appleInstallAdd"></li><li data-i18n="appleInstallWebApp"></li><li data-i18n="appleInstallLaunch"></li></ol>${text('appleInstallLimits','p','class="hint"')}<a href="https://support.apple.com/guide/iphone/iphea86e5236/ios" target="_blank" rel="noopener noreferrer" data-i18n="appleInstallSource"></a> · <a href="https://support.apple.com/guide/ipad/ipad8f1f7a29/ipados" target="_blank" rel="noopener noreferrer" data-i18n="appleInstallIpadSource"></a></details>${text('installGuide','p','class="hint"')}<p class="link-line"><button id="diagnostics-link" type="button" data-i18n="diagnostics"></button></p>${text('diagnosticsHint','p','class="hint"')}</div>
        <div class="panel">${text('sessionTitle','h3')}${text('sessionBody','p','class="hint"')}<p class="link-line"><a href="${REPO}/tree/feature/web-edition/extensions/firefox-containers" target="_blank" rel="noopener noreferrer" data-i18n="extension"></a></p><p class="link-line"><a id="session-lab-link" href="/session-lab/" target="_blank" rel="noopener noreferrer" data-i18n="sessionLab"></a></p>${text('sessionLabHint','p','class="hint"')}</div>
        <div class="panel backup-panel" id="data-settings">${text('launcherBackup','h3')}<div class="row"><button id="export-data">${text('export')}</button><button id="import-data">${text('import')}</button><input id="import-file" type="file" accept="application/json,.json" hidden></div>${text('importHint','p','class="hint"')}</div>
        <details class="panel fold">${text('knownLimits','summary')}${text('limitsIntro','p','class="hint"')}<ul class="help-list"><li data-i18n="wolvesvilleLimit"></li><li data-i18n="mobileLimit"></li><li data-i18n="keyboard"></li></ul><div class="row"><a class="button" href="${REPO}/tree/feature/web-edition/web/docs" target="_blank" rel="noopener noreferrer" data-i18n="guide"></a><a class="button" href="${REPO}/releases" target="_blank" rel="noopener noreferrer" data-i18n="android"></a></div></details>
      </section>
      <section data-views="diagnostics" hidden><div id="diagnostic-panel"></div></section>
      <section data-views="localFiles" hidden><div id="local-library-panel"></div></section>
      <section data-views="runtime" hidden><div class="sr-only">${text('runtime', 'h2')}${text('runtimeRetained', 'p')}</div><div id="owned-runtime-host"></div></section>
      <section data-views="runtimeLab" hidden><div class="lab-bar">
        <button data-home>${glyph('M20 12H4m7-7-7 7 7 7')}${text('home')}</button>
        ${text('runtimeLab','h2')}
        <button id="lab-info" aria-haspopup="dialog">${glyph('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7h.01')}${text('moreInfo','span','class="sr-only"')}</button>
      </div>
      <dialog id="lab-help" aria-labelledby="lab-title">${text('runtimeLab','h2','id="lab-title"')}${text('runtimeLabLimit','p')}${text('runtimeLabRetained','p')}<form method="dialog" class="dialog-actions"><button>${text('closeInfo')}</button></form></dialog>
      <div id="local-runtime-lab-recovery" class="notice" role="alert" hidden>${text('runtimeLabUnavailable', 'p')}<button id="retry-local-runtime-lab" hidden disabled>${text('runtimeLabRetry')}</button></div><div id="local-runtime-lab-host"></div></section>
      <footer>${text('footer')}<span><a href="${REPO}" target="_blank" rel="noopener noreferrer" data-i18n="source"></a> · ${text('footerScope')}</span></footer>
    </main>
  </div></div>
  <dialog class="sheet" id="app-menu" aria-labelledby="menu-title">
    <div class="handle"></div>
    <form method="dialog"><h2 id="menu-title" tabindex="-1" autofocus>${wutMark} WUT BROWSER</h2><button class="icon quiet">${closeIcon}${text('closePanel','span','class="sr-only"')}</button></form>
    <div class="menu-content">
    <div class="menu-lead">${text('gameHub','h3')}<strong id="menu-count"></strong></div>
    ${menuItem('settings','settingsUpdates',gearPath)}
    ${menuItem('privacy','isolationTitle','M12 2 3 6v6c0 5 5 9 9 10 4-1 9-5 9-10V6zM8 12l3 3 5-6')}
    ${menuItem('profiles','profileTitle','M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 20v-2c0-2.7 5.3-4 8-4s8 1.3 8 4v2z')}
    <button data-menu="workspace">${gridIcon}${text('splitLabel')}</button>
    ${menuItem('layouts','workspaces','M3 3h8v10H3zM13 3h8v6h-8zM3 15h8v6H3zM13 11h8v10h-8z')}
    ${text('gamesHeading','h3')}
    ${menuItem('library','gameLibrary','M12 3l2.8 5.8L21 10l-4.5 4.4 1 6.1L12 17.6l-5.5 2.9 1-6.1L3 10l6.2-1.2Z')}
    ${text('cloudHeading','h3')}
    ${menuItem('apps','hostApps','M7 6h10q3 0 4 5l1 6q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-6q1-5 4-5zM6 10h4M8 8v4m7-2h.1m2.9 2h.1')}
    ${desktop?'':menuItem('quality','quality','M3 4h18v14H3zM8 21h8M6 13l4-4 3 3 2-2 3 3')}
    ${menuItem('size','screenSize','M3 4h18v16H3zM6 12V7h5M18 12v5h-5')}
    ${menuItem('scan','scanNow','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 15v2M15 21h2M21 21h.1')}
    ${menuItem('cloud','cloudTitle','M7 19h11a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12-1A5 5 0 0 0 7 19')}
    ${text('diagnosticHeading','h3')}
    ${menuItem('monitor','monitor','M4 19a10 10 0 1 1 16 0H4Z M11 14l7-6-5 8a1.5 1.5 0 1 1-2-2Z')}
    ${menuItem('diagnostics','quickNetwork','M2 9q10-9 20 0M5 13q7-7 14 0M9 17q3-3 6 0M12 20h.1')}
    ${menuItem('lab','testLab','M8 3h8M10 3v8L4 20h16l-6-9V3M7 16h10')}
    ${menuItem('gaming','gaming','M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6')}
    ${desktop ? '' : menuItem('tools','webTools','M4 5h16v12H4zM8 21h8M12 17v4')}
    <small>${desktop ? 'v' + esc(__DESKTOP_VERSION__) + ' · Desktop' : 'v' + esc(APP_VERSION) + ' · Web Edition'}</small>
    </div>
  </dialog>
  <dialog class="sheet" id="sub-panel" aria-labelledby="sub-title">
    <form method="dialog"><button type="button" id="menu-back" class="icon quiet">${glyph('M20 12H4 M12 4l-8 8 8 8')}${text('backMenu','span','class="sr-only"')}</button>
      <h2 id="sub-title" tabindex="-1"></h2><button class="icon quiet">${closeIcon}${text('closePanel','span','class="sr-only"')}</button></form>
    <div id="sub-content"></div>
  </dialog>
  <dialog class="sheet" id="split-sheet" aria-labelledby="split-title">
    <div class="handle"></div>
    <form method="dialog">${text('splitLabel','h2','id="split-title" tabindex="-1" autofocus')}<button class="icon quiet">${closeIcon}${text('closePanel','span','class="sr-only"')}</button></form>
    <div class="split-options">${[1,2,4,6,8,9,12,16].map(n => `<button data-count="${n}"><span aria-hidden="true" class="layout-sample cols-${Math.ceil(Math.sqrt(n))}">${'<i></i>'.repeat(n)}</span>${n}</button>`).join('')}<button data-count="0">${gridIcon}${text('allScreens')}</button></div>
    <div class="split-head"><button id="split-new">${glyph('M12 5v14M5 12h14')}${text('newTab')}</button>
    <button id="split-spaces">${monitorIcon}${text('workspaces')}</button></div>
    <div id="screen-selector"></div>
    ${text('resizeLabel','label','for="pane-size"')}<input type="range" id="pane-size" min="28" max="72" value="50">
    <div class="swap-controls"><select id="swap-a" aria-label="A"></select><select id="swap-b" aria-label="B"></select><button id="swap">${text('swapLabel')}</button></div>
  </dialog>
  <button id="exit-game" class="icon">${glyph('M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6')}${text('exitFullscreen','span','class="sr-only"')}</button>
  <dialog id="qr-screen" aria-labelledby="qr-title">
    <header><button type="button" id="qr-back">${glyph('M20 12H4 M12 4l-8 8 8 8')}${text('scanBack','span','class="sr-only"')}</button>${text('scanNow','h2','id="qr-title"')}</header>
    <div class="qr-body">
      <div class="qr-view">
        <video id="camera-view" muted playsinline hidden></video>
        <div class="qr-guide" aria-hidden="true"><i></i><i></i><i></i><i></i>${scanIcon}</div>
      </div>
      <section>
        ${text('scanGuide','h3')}
        <p id="qr-hint" role="status"></p>
        <button type="button" class="primary" id="qr-start">${scanIcon}${text('scanStart')}</button>
        <button type="button" id="qr-image">${glyph('M3 4h18v16H3zM3 17l5-5 4 4 4-6 5 7M9 8h.1')}${text('directQR')}</button>
        <button type="button" id="qr-manual">${text('directAdd')}</button>
        ${text('scanPrivacy','small')}
      </section>
    </div>
  </dialog>
  <button class="float-controls icon" id="float-top" aria-label="${esc(t('toTop'))}" hidden>↑</button><div id="toast" class="toast" role="status" hidden></div><dialog id="dialog"><form id="dialog-form"></form></dialog>`;

function toast(message: string): void {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
}

const renderDesktopQuality = desktop?.quality
  ? desktopQuality($<HTMLDetailsElement>('#desktop-quality'), desktop.quality) : undefined;
const selectCloudProfile = bindCloudPlay($('#cloud-play'), activeId);
const compute = $<HTMLSelectElement>('#compute-source');
const tabs = bindBrowserTabs(compute, {
  text: t, toast, profile: () => activeId, playApp,
  playAll(copies) {
    const ids = copies.map(tab=>playApp(tab,undefined,true)).filter((id):id is string=>!!id);
    if (!ids.length) return;
    selectedCopy=ids[0];
    navigate('workspace');
    split.restore({ids,ratio:50});
  },
  forgetApps: host => {
    for (const [pane,player] of players) {
      if (pane.dataset.target!==host) continue;
      const id = pane.dataset.tabId!;
      player.close();
      players.delete(pane);
      forgetAppTab(id);
      const session = sessions.get(pane.dataset.launcherId!);
      session?.panes.delete(id);
      if (session && !desktop) saveOrder(pane.dataset.launcherId!,session.panes);
      if (session?.focusedPane===id) session.focusedPane='';
      removeFromWorkspaces(pane.dataset.launcherId!,id);
      if (focusedPane===id) focusedPane='';
      pane.remove();
    }
    render();
  },
  changed: () => renderPanes(),
  alternative: (id, url, host) => {
    if (panes.has(id)) requestPane(url, new URL(url).hostname, host);
  },
});

function profileName(p: typeof profiles[number]): string {
  return p.name || t('mainProfile');
}

function renderProfiles(): void {
  const list = $('#profile-tabs');
  const signature = JSON.stringify([profiles, activeId, store.state.settings.lang]);
  if (profileSignature === signature) return;
  profileSignature = signature;
  list.setAttribute('aria-label', t('profiles'));
  for (const [id, label] of [['#new-profile', t('addProfile')], ['#edit-profile', t('renameProfile')]]) {
    $(id).setAttribute('aria-label', label);
    $(id).title = label;
  }
  list.replaceChildren(...profiles.map((p, i) => {
    const button = document.createElement('button');
    const selected = p.id === activeId;
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.setAttribute('aria-controls', 'main');
    button.tabIndex = selected ? 0 : -1;
    button.className = 'profile-tab';
    button.title = profileName(p);
    button.dataset.profile = p.id;
    const avatar = document.createElement('span');
    avatar.className = 'avatar color-' + (i % 5);
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = String(i + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.textContent = profileName(p);
    const number = document.createElement('small');
    number.className = 'profile-count';
    button.append(avatar, number, name);
    button.onclick = () => switchProfile(p.id);
    return button;
  }));
  updateProfileCounts();
  list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateProfileCounts() {
  for (const button of document.querySelectorAll<HTMLElement>('#sub-content .profile-tab')) {
    const count = sessions.get(button.dataset.profile!)?.panes.size ?? 0;
    button.querySelector('small')!.textContent = t('tabTotal') + ' · ' + count;
  }
}

function launcherSession(id: string) {
  let session = sessions.get(id);
  if (!session) {
    const launcher = createLauncherStore(id, store.state.settings);
    launcher.subscribe(() => { if (activeId === id) render(); });
    session = { store: launcher, panes: new Map<string, HTMLElement>(), focusedPane: '' };
    sessions.set(id, session);
  }
  return session;
}

function switchProfile(id: string): void {
  if (id === activeId || !profiles.some(p => p.id === id)) return;
  const previous = sessions.get(activeId)!;
  previous.focusedPane = focusedPane;
  panes.forEach(pane => { pane.hidden = true; });
  const next = launcherSession(id);
  window.WutKeyboard.hide();
  compute.value = supportsLocal ? 'local' : 'external';
  activeId = id;
  native.profile(id);
  selectProfile(id);
  ({ store, panes, focusedPane } = next);
  filter = 'all'; shown = 24; dragId = null;
  $('#address-error').textContent = '';
  $<HTMLInputElement>('#address').value = '';
  selectCloudProfile(id);
  tabs.restoreChoice();
  $('.site-list').scrollTop = 0;
  render();
  $('#profile-tabs [aria-selected=true]').focus({ preventScroll: true });
}

function editProfile(rename: boolean): void {
  const current = rename ? profiles.find(p => p.id === activeId) : undefined;
  const label = current ? profileName(current) : t('profile') + ' ' + (profiles.length + 1);
  showDialog(t(rename ? 'renameProfile' : 'addProfile'),
    '<p>' + esc(t('profileScope')) + '</p><div class="field"><label for="profile-name">' + esc(t('profileName')) +
    '</label><input id="profile-name" required name="name" autocomplete="off" maxlength="32" value="' + esc(label) + '"></div>',
    data => {
      const name = String(data.get('name') ?? '').trim();
      if (!name || profiles.some(p => p !== current && profileName(p) === name)) { toast(t('profileInvalid')); return; }
      try {
        const id = saveProfile(name, current);
        profiles = profileList();
        if (rename) renderProfiles(); else switchProfile(id);
      } catch { toast(t('storageProblem')); }
    }, t(rename ? 'renameProfile' : 'addProfile'));
  $<HTMLInputElement>('#profile-name').select();
}

$('#new-profile').onclick = () => editProfile(false);
$('#edit-profile').onclick = () => editProfile(true);
$('#profile-tabs').onkeydown = event => {
  const current = profiles.findIndex(p => p.id === activeId);
  const key = event.key;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
  event.preventDefault();
  const index = key === 'Home' ? 0 : key === 'End' ? profiles.length - 1 :
    (current + profiles.length + (key === 'ArrowRight' ? 1 : -1)) % profiles.length;
  switchProfile(profiles[index].id);
};
observeProfiles(() => {
  const updated = profileList();
  if (updated.some(p => p.id === activeId)) { profiles = updated; renderProfiles(); }
});

const players = new Map<HTMLElement,ReturnType<typeof appPlayer>>();
const native = nativeWorkspace({
  notice:toast, changed:renderPanes,
  grid:ids=>{
    navigate('workspace');
    split.restore({ids,ratio:50});
  },
  open:(row,slot,restore,origin,instanceId)=>{
    const id=row.id;
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return;
    const existing=panes.get(id);
    if(existing && (existing.dataset.nativeOrigin!==origin || existing.dataset.nativeInstance!==instanceId)) return;
    if(!panes.has(id)){
      const pane=document.createElement('article');
      pane.className='pane';
      Object.assign(pane.dataset,{kind:'native',tabId:id,launcherId:activeId,
        caption:slot.app+' · '+row.name,sessionNumber:sessionNumber(id,panes)});
      pane.innerHTML='<div class="pane-head"><button class="native-handle" aria-label="ลากสลับจอ">⠿</button>'+
        '<div class="pane-label"><strong></strong></div><button class="icon" data-close-pane="'+id+
        '" aria-label="'+esc(t('closePane'))+'">×</button></div>';
      pane.querySelector('strong')!.textContent=pane.dataset.caption!;
      pane.querySelector<HTMLElement>('.pane-label')!.onclick=()=>focusPane(id);
      split.drag(pane.querySelector<HTMLElement>('.native-handle')!,id);
      panes.set(id,pane);
      $('#panes').append(pane);
      native.attach(pane,instanceId,origin);
    }
    if(restore) return;
    navigate('workspace');
    focusPane(id);
  }
});
native.profile(activeId);
let openingNative=false;
async function openNative(){
  if(openingNative) return;
  openingNative=true;
  try {
    const profile=activeId;
    const here=!desktop && (native.connected() || await hasReceiver());
    if(profile!==activeId || document.querySelector('dialog[open]')) return;
    window.WutKeyboard.hide();
    if(here){ native.show(); return; }
    const thai=store.state.settings.lang==='th';
    const hint=(thai?'กรอกที่อยู่ HTTPS ของโฮสต์คุณ ตรวจที่อยู่ในแท็บใหม่ก่อนใส่รหัสเครื่องรับ':
      'Enter your host’s HTTPS address. Verify it in the new tab before entering your invitation code.')+
      (desktop ? (thai?' โฮสต์ในเครื่องใช้ ':' On this computer you can use ')+'http://127.0.0.1:8341' : '');
    showDialog('Android · Native',
      '<label for="native-host">'+hint+'</label><input id="native-host" name="host" inputmode="url" '+
      'placeholder="https://192.168.1.20:8341" dir="ltr" autocomplete="off" spellcheck="false" maxlength="2048" required>',
      data=>{
        const url=receiverAddress(String(data.get('host') || ''),!!desktop);
        if(!url || profile!==activeId) return;
        if(desktop) addPane(url,'Android · Native','local');
        else window.open(url,'_blank','noopener,noreferrer');
      }, t('openTab'));
    const address=$<HTMLInputElement>('#native-host');
    const submit=$<HTMLButtonElement>('#dialog-form button[type=submit]');
    submit.disabled=true;
    address.oninput=()=>{submit.disabled=!receiverAddress(address.value,!!desktop);};
  } finally { openingNative=false; }
}
$('#native-home').onclick=()=>void openNative();
let selectedCopy = '';
function displayPlayers() {
  native.display(!document.hidden && view==='workspace');
  for (const [pane,player] of players) {
    const id = pane.dataset.tabId!;
    const active = !document.hidden && view==='workspace' && panes.get(id)===pane && !pane.hidden;
    const selected = focusedPane===id || (!focusedPane && pane.dataset.copy==='true' && selectedCopy===id);
    pane.classList.toggle('selected-copy',active && selected && !focusedPane);
    player.show(active, active && selected);
  }
}
document.addEventListener('visibilitychange',displayPlayers);
window.addEventListener('pagehide',()=>players.forEach(player=>player.show(false)));
window.addEventListener('pageshow',displayPlayers);
const deferred = new WeakMap<HTMLElement, () => void>();
function focusPane(id: string) {
  const selected = panes.get(id);
  if (selected) deferred.get(selected)?.();
  if (focusedPane !== id) {
    window.WutKeyboard.hide();
    for (const [other, pane] of panes) {
      if (id && id !== other && pane.dataset.kind === 'cloud') {
        pane.querySelector('iframe')?.contentWindow?.wutTab?.visible(false);
      }
    }
    focusedPane = id;
  }
  renderPanes();
}
const switcher = floatingTabs($<HTMLButtonElement>('#floating-screen'), {
  panes: () => panes, current: () => focusedPane, select: focusPane, failed: () => toast(t('fullscreenFailed')),
});
const split = splitControls(() => panes, focusPane);
const picture=desktop ? undefined : pictureControls({
  panes:()=>panes, profile:()=>activeId, focused:()=>focusedPane, active:()=>view==='workspace',
  shared:p=>players.get(p), name:caption, notice:toast, resize:p=>quick.chooseSize(p)
});
if (picture) {
  const activate=(event:Event)=>{
    const pane=(event.target as Element).closest<HTMLElement>('.pane');
    if (pane) picture.select(pane);
  };
  $('#panes').addEventListener('wut-control',activate);
  $('#panes').addEventListener('pointerdown',activate,true);
  $('#panes').addEventListener('click',event=>{
    const pane=(event.target as Element).closest('[data-connection]')?.closest<HTMLElement>('.pane');
    if (pane) picture.show(pane);
  });
}
new ResizeObserver(() => arrange($('#panes'), panes, focusedPane)).observe($('#panes'));
let paneSignature = '';
function renderPanes(): void {
  if (view === 'settings') renderDesktopQuality?.(panes, focusedPane, store.state.settings.lang);
  switcher.update();
  const bar = $('#pane-tabs');
  const next = JSON.stringify([activeId, [...panes].map(([id, pane]) => [id, pane.querySelector('strong')?.textContent, pane.dataset.kind, pane.dataset.alias, pane.dataset.pin, pane.dataset.sessionNumber]), focusedPane, store.state.settings.lang]);
  tabs.layout();
  syncAddress();
  arrange($('#panes'), panes, focusedPane);
  const visibleCount = [...panes.values()].filter(pane=>!pane.hidden).length;
  $('#all-live').hidden = panes.size < 2;
  $('#all-live b').textContent = String(panes.size);
  $('#home-screens b').textContent = String(panes.size);
  $('#all-live').setAttribute('aria-pressed', String(visibleCount===panes.size));
  $('#menu-count').textContent = visibleCount + ' / ' + panes.size + ' ' + t('screenUnit');
  displayPlayers();
  if (paneSignature === next) { picture?.refresh(); return; }
  paneSignature = next;
  bar.replaceChildren();
  bar.hidden = !panes.size;

  const add = (id: string, label: string) => {
    const button = document.createElement('button');
    const pane = panes.get(id);
    if (pane) {
      const title = document.createElement('strong'), subtitle = document.createElement('small');
      const pieces = label.split(' · ');
      button.dataset.tabId=id;
      button.dataset.slot = String(pane.dataset.sessionNumber || bar.childElementCount).padStart(2,'0');
      button.dataset.kind = pane.dataset.kind || '';
      title.textContent = (pane.dataset.kind === 'deferred' ? '▷ ' : '') + (desktop ? pieces.at(-1) ?? label : (pane.dataset.pin ? '★ ' : '') + caption(pane));
      button.setAttribute('aria-label', tabName(pane));
      if (!desktop) {
        const group=pane.querySelector<HTMLElement>('.pane-label')!;
        let tag=group.querySelector<HTMLElement>('.tab-name');
        if (!tag) { tag=document.createElement('span'); tag.className='tab-name'; group.append(tag); }
        tag.textContent=tabName(pane);
        group.setAttribute('aria-label',tag.textContent);
      }
      const source=pieces.slice(1,-1).join(' · ');
      subtitle.textContent=(pane.dataset.kind === 'cloud' ? '☁ ' : '') +
        [source,profiles.find(p=>p.id===activeId)?.name].filter(Boolean).join(' · ');
      button.append(title,subtitle);
      bindTabActions(button, pane, id);
    } else button.textContent = label;
    button.setAttribute('aria-pressed', String(focusedPane === id));
    button.onclick = () => {
      if (button.dataset.held) { delete button.dataset.held; return; }
      if (id) focusPane(id); else split.all();
      $('#pane-tabs [aria-pressed=true]').focus({ preventScroll: true });
    };
    bar.appendChild(button);
  };
  add('', t('allPanes'));
  panes.forEach((pane, id) => {
    add(id, pane.dataset.sessionNumber + ' · ' + pane.querySelector('strong')!.textContent);
  });
  picture?.refresh();
  requestAnimationFrame(()=>quick.draw());
  bar.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}


async function commit(action: () => Promise<unknown>, success?: CopyKey): Promise<void> {
  try { await action(); if (success) toast(t(success)); }
  catch (error) { toast(`${t('storageProblem')}: ${error instanceof Error ? error.message : String(error)}`); render(); }
}

function navigate(next: View): void {
  if (appLayout && next === 'home') next = 'workspace';
  if (next !== view) {
    subPanel.close();
    $<HTMLDetailsElement>('#cloud-play').open = false;
    if (document.body.classList.contains('floating-tabs')) switcher.exit();
    document.body.classList.remove('gaming','full-tabs');
    $('#main').scrollTop = 0;
    if (view === 'workspace') $<HTMLInputElement>('#address').value = '';
    window.WutKeyboard.hide();
  }
  view = next;
  $('.shell').dataset.view = view;
  document.querySelectorAll<HTMLElement>('[data-views]').forEach(el => { el.hidden = !el.dataset.views!.split(' ').includes(view); });
  document.querySelectorAll<HTMLElement>('[data-nav]').forEach(el => el.setAttribute('aria-current', el.dataset.nav === view ? 'page' : 'false'));
  $('#section-name').textContent = t(view);
  $('#float-top').hidden = view !== 'workspace' || $('#main').scrollHeight <= $('#main').clientHeight;
  if (view === 'settings') void readBattery();
  if (view === 'runtime') showOwnedRuntime();
  if (view === 'runtimeLab') showLocalRuntimeLab();
  if (view === 'localFiles') void showLocalLibrary(); else localLibraryPanel?.hide();
  render();
}

function showOwnedRuntime(): void {
  if (ownedRuntime) return;
  const frame = document.createElement('iframe');
  frame.id = 'owned-runtime'; frame.className = 'owned-runtime-frame';
  frame.title = 'Wut Orbit Catch'; frame.referrerPolicy = 'no-referrer';
  frame.sandbox.add('allow-scripts', 'allow-same-origin', 'allow-downloads', 'allow-modals');
  frame.allow = 'fullscreen; autoplay';
  frame.src = new URL(`/runtime/?lang=${store.state.settings.lang}&embedded=1`, location.origin).href;
  $('#owned-runtime-host').append(frame); ownedRuntime = frame;
}

function showLocalRuntimeLab(): void {
  if (ownedRuntimeLab) return;
  const frame = document.createElement('iframe'), language = store.state.settings.lang;
  const destination = new URL(__LOCAL_RUNTIME_LAB_PATH__, location.origin);
  const recovery = $('#local-runtime-lab-recovery'), retry = $<HTMLButtonElement>('#retry-local-runtime-lab');
  ownedRuntimeLabState = 'loading'; recovery.hidden = true; retry.hidden = true; retry.disabled = true;
  frame.id = 'local-runtime-lab'; frame.className = 'owned-runtime-frame';
  frame.title = t('runtimeLab'); frame.referrerPolicy = 'no-referrer';
  frame.sandbox.add('allow-scripts', 'allow-same-origin');
  const failed = () => {
    if (frame !== ownedRuntimeLab || ownedRuntimeLabState === 'ready') return;
    ownedRuntimeLabState = 'failed'; recovery.hidden = false; retry.hidden = false; retry.disabled = false;
  };
  const initialLanguage = () => {
    if (frame !== ownedRuntimeLab || ownedRuntimeLabState === 'ready') return;
    try {
      const childDocument = frame.contentDocument;
      if (!childDocument || new URL(childDocument.URL).href !== destination.href) { failed(); return; }
      const choice = childDocument.querySelector<HTMLSelectElement>('#language');
      if (!choice || typeof choice.onchange !== 'function' || !childDocument.querySelector('#create') || !childDocument.querySelector('#status')) { failed(); return; }
      // Use the qualified page's existing UI handler; its modules stay byte-exact.
      // Only this first-open language is inherited. Later choices belong to the Lab.
      choice.value = language; choice.dispatchEvent(new Event('change', { bubbles: true }));
      ownedRuntimeLabState = 'ready'; recovery.hidden = true; retry.hidden = true; retry.disabled = true;
      frame.removeEventListener('load', initialLanguage);
      frame.removeEventListener('error', failed);
    } catch { failed(); }
  };
  frame.addEventListener('load', initialLanguage); frame.addEventListener('error', failed);
  frame.src = destination.href;
  ownedRuntimeLab = frame; $('#local-runtime-lab-host').append(frame);
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== ownedRuntime?.contentWindow) return;
  if (event.data?.schema === 1 && event.data.type === 'wut-owned-runtime-return') navigate('home');
  if (event.data?.schema !== 1 || event.data.type !== 'wut-owned-runtime-export') return;
  const requestId: unknown = event.data.requestId;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)) return;
  let prepared = false;
  try {
    const value: unknown = event.data.save;
    if (!isOrbitSave(value)) throw new Error('invalid-owned-save');
    // Copy bounded numeric fields only. Never relay paths, URLs, scripts or arbitrary files.
    const save = { schema: 1, runtime: 'wut-orbit-v1', x: value.x, y: value.y, vx: value.vx, vy: value.vy,
      score: value.score, misses: value.misses, elapsedSeconds: value.elapsedSeconds };
    const bytes = new TextEncoder().encode(JSON.stringify(save, null, 2) + '\n');
    if (bytes.byteLength > 16_384) throw new Error('owned-save-too-large');
    const href = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = href; link.download = 'wut-orbit-save.json';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30_000); prepared = true;
  } catch { /* Reply reports preparation failure; it never claims that a download completed. */ }
  ownedRuntime?.contentWindow?.postMessage({ schema: 1, type: 'wut-owned-runtime-export-result', requestId, prepared }, location.origin);
});

async function showLocalLibrary(): Promise<void> {
  if (!localLibraryPanel && !localLibraryLoading) {
    localLibraryLoading = (async () => {
      const { mountLocalLibrary } = await import('./library');
      localLibraryPanel = mountLocalLibrary($('#local-library-panel'), { language: store.state.settings.lang, onClose: () => navigate('home') });
      if (view !== 'localFiles') localLibraryPanel.hide();
      await localLibraryPanel.ready;
    })().finally(() => { localLibraryLoading = null; });
  }
  try { await localLibraryLoading; if (view === 'localFiles') localLibraryPanel?.show(); }
  catch { toast(t('localFilesUnavailable')); }
}

function userUrl(input: string): string {
  if (/[\u0000-\u001f\u007f\\]/.test(input)) throw new Error('Invalid URL characters');
  const value = input.trim();
  return validateUrl(/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(value) ? value : `https://${value}`);
}

function readAddress(): string | null {
  try { const url = userUrl($<HTMLInputElement>('#address').value); $('#address-error').textContent = ''; return url; }
  catch { $('#address-error').textContent = t('invalidUrl'); $<HTMLInputElement>('#address').focus(); return null; }
}

function record(url: string, name: string, cardId?: string): void {
  void commit(() => store.recordLaunchAttempt({ cardId: cardId ?? null, name, url }));
}

function currentPane() {
  if (view !== 'workspace') return;
  return panes.get(focusedPane) ?? (panes.size === 1 ? [...panes.values()][0] : undefined);
}

function syncAddress() {
  if (view !== 'workspace') return;
  const pane = currentPane();
  const address = $<HTMLInputElement>('#address');
  if (document.activeElement !== address) {
    const url = pane?.dataset.url ?? '';
    address.value = appLayout && url ? new URL(url).host : url;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-page]')) {
    button.disabled = !pane || ['blank','deferred','native'].includes(pane.dataset.kind!) || (button.dataset.page !== 'reload' && ['lab', 'embed','app'].includes(pane.dataset.kind!));
  }
}

function openAddress(): void {
  const url = readAddress();
  if (!url) return;
  const pane = currentPane();
  if (pane && pane.dataset.kind === 'blank') {
    if (!url.startsWith('https://')) { toast(t('embedHttps')); return; }
    if (isGameAddress(url)) pane.dataset.size = '360x800';
    tabs.attach(pane, pane.dataset.tabId!, activeId, url, 'local');
    pane.querySelector('strong')!.textContent = 'Local · ' + new URL(url).hostname;
    $('#address').blur();
    if (isGameAddress(url)) pane.dataset.wolvesville = '1';
    if (pane.dataset.game || isGameAddress(url)) setLocalSize(pane,360,800);
    render();
    return;
  }
  if (pane?.dataset.kind === 'deferred') { deferred.get(pane)?.(); }
  if (pane && pane.dataset.kind !== 'lab' && pane.dataset.kind !== 'app' && pane.dataset.kind !== 'native') {
    if (pane.dataset.kind !== 'desktop' && !url.startsWith('https://')) { toast(t('embedHttps')); return; }
    $('#address').blur();
    if (pane.dataset.kind === 'embed' && !pane.dataset.size && isGameAddress(url)) setLocalSize(pane,360,800);
    tabs.command(pane, 'navigate', url);
  } else requestPane(url, new URL(url).hostname);
}

function showDialog(title: string, content: string, action: (data: FormData) => void | Promise<void>, confirmLabel: string): void {
  const dialog = $<HTMLDialogElement>('#dialog');
  if (dialog.open) dialog.close();
  lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialogAction = action;
  $('#dialog-form').innerHTML = `<h2 id="dialog-title" ${content.includes('id="new-tab-fields"') ? 'tabindex="-1" autofocus' : ''}>${esc(title)}</h2>${content}<div class="dialog-actions"><button type="button" data-cancel>${esc(t('cancel'))}</button><button type="submit" class="primary">${esc(confirmLabel)}</button></div>`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.showModal();
}

function confirmAction(title: string, message: string, action: () => void | Promise<void>, label = t('confirm')): void {
  showDialog(title, `<p>${esc(message)}</p>`, action, label);
}

function editCard(card?: Card, initialUrl = ''): void {
  const url = card?.url ?? initialUrl;
  showDialog(t(card ? 'edit' : 'add'), `<div class="field"><label for="site-name">${esc(t('name'))}</label><input id="site-name" name="name" value="${esc(card?.name ?? '')}" maxlength="100" autocomplete="off"></div><div class="field"><label for="site-url">${esc(t('url'))}</label><input id="site-url" name="url" type="text" inputmode="url" required maxlength="2048" value="${esc(url)}" spellcheck="false"></div>
    <div class="field"><label for="game-group">${esc(t('gameGroup'))}</label><input id="game-group" name="group" maxlength="48" value="${esc(card?.group)}"></div>
    <div class="field"><label for="game-icon">${esc(t('gameIcon'))}</label><input id="game-icon" name="icon" maxlength="12" value="${esc(card?.icon)}" placeholder="🎮"></div>`, async data => {
    let safe: string;
    try { safe = userUrl(String(data.get('url') ?? '')); } catch { toast(t('invalidUrl')); return; }
    const name = String(data.get('name') ?? '').trim() || new URL(safe).hostname;
    const values = { name, url: safe, group: String(data.get('group') ?? ''), icon: String(data.get('icon') ?? '') };
    await commit(() => card ? store.updateCard(card.id, values) : store.addCard(values), 'saved');
  }, t('save'));
}

function cardButton(action: string, id: string, key: CopyKey, symbol: string, pressed?: boolean, disabled = false): string {
  return `<button data-card-action="${action}" data-card-id="${esc(id)}" aria-label="${esc(t(key))}" title="${esc(t(key))}" ${pressed === undefined ? '' : `aria-pressed="${pressed}"`} ${disabled ? 'disabled' : ''}>${glyph(symbol)}</button>`;
}

function orderedCards(): Card[] {
  return [...store.state.cards.filter(c => c.pinned), ...store.state.cards.filter(c => !c.pinned)].filter(c => filter !== 'favorites' || c.favorite);
}

function cardMarkup(card: Card, index: number, total: number): string {
  const blocked = store.status !== 'ready';
  const peers = store.state.cards.filter(c => c.pinned === card.pinned);
  index = peers.findIndex(c => c.id === card.id);
  total = peers.length;
  const mark = card.icon || card.name.trim().slice(0, 1).toLocaleUpperCase();
  return `<article class="card" draggable="${!blocked}" data-card-id="${esc(card.id)}"><div class="card-header"><span class="site-mark" aria-hidden="true">${esc(mark)}</span><div class="card-tags">${card.group ? `<span class="card-tag">${esc(card.group)}</span>` : ''}${card.pinned ? `<span class="card-tag">${esc(t('pinned'))}</span>` : ''}${card.favorite ? '<span class="card-tag" aria-hidden="true">★</span>' : ''}</div></div><h3>${esc(card.name)}</h3><p class="card-url" title="${esc(card.url)}">${esc(card.url)}</p><a class="button primary" href="${esc(card.url)}" target="_blank" rel="noopener noreferrer" data-launch="${esc(card.id)}">${esc(t('open'))}</a><div class="card-tools">${cardButton('clone',card.id,'cloneGame','M9 9h12v12H9z M5 15H3V3h12v2 M12 15h6 M15 12v6',undefined,blocked)}${cardButton('favorite',card.id,card.favorite?'unfavorite':'favorite','M12 3l2.8 5.8L21 10l-4.5 4.4 1 6.1L12 17.6l-5.5 2.9 1-6.1L3 10l6.2-1.2Z',card.favorite,blocked)}${cardButton('pin',card.id,card.pinned?'unpin':'pin','m14 3 7 7-3 1-4 4-1 4-8-8 4-1 4-4Z M9 15l-6 6',card.pinned,blocked)}${cardButton('embed',card.id,'embed','M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM12 3v18')}${cardButton('edit',card.id,'edit','m15 5 4 4 M4 16 17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1Z',undefined,blocked)}${cardButton('up',card.id,'up','M12 20V4m-6 6 6-6 6 6',undefined,blocked||index===0)}${cardButton('down',card.id,'down','M12 4v16m-6-6 6 6 6-6',undefined,blocked||index===total-1)}${cardButton('remove',card.id,'remove','M6 6l12 12M18 6 6 18',undefined,blocked)}</div></article>`;
}

function formatTime(value: string | number): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(store.state.settings.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const gameGroup = document.createElement('select');
gameGroup.id = 'game-group-filter';
$('#cards').before(gameGroup);
gameGroup.onchange = () => { shown = 24; renderCards(); };
function renderCards(): void {
  const previous = gameGroup.value;
  const groups = [...new Set(store.state.cards.map(card => card.group ?? '').filter(Boolean))];
  gameGroup.hidden = !groups.length;
  gameGroup.setAttribute('aria-label', t('gameGroup'));
  gameGroup.replaceChildren(new Option(t('allGames'), ''), ...groups.map(g => new Option(g,g)));
  if (groups.includes(previous)) gameGroup.value = previous;
  const cards = orderedCards().filter(c => !gameGroup.value || c.group === gameGroup.value);
  const signature = JSON.stringify([cards, store.status, store.state.settings.lang, filter, shown]);
  if (signature !== cardsSignature) {
    const active = document.activeElement as HTMLElement | null;
    const focusedCardId = active?.dataset.cardId;
    const focusedAction = active?.dataset.cardAction;
    $('#cards').innerHTML = cards.slice(0, shown).map((c,i) => cardMarkup(c,i,cards.length)).join('');
    cardsSignature = signature;
    if (focusedCardId && focusedAction) {
      const replacement = Array.from(document.querySelectorAll<HTMLElement>('[data-card-action]')).find(el => el.dataset.cardId === focusedCardId && el.dataset.cardAction === focusedAction);
      replacement?.focus({ preventScroll: true });
    }
  }
  $('.filter-row').classList.toggle('available', store.state.cards.length > 1 || filter === 'favorites' || cards.some(c => c.favorite));
  $('#cards-empty').hidden = cards.length > 0;
  $('#show-more').hidden = cards.length <= shown;
  $('#card-count').textContent = `${cards.length} ${t('savedLabel')}`;
  $('#saved-count').textContent = String(store.state.cards.length);
  document.querySelectorAll('[data-filter]').forEach(el => el.setAttribute('aria-pressed', (el as HTMLElement).dataset.filter === filter ? 'true' : 'false'));
}

function renderHistory(): void {
  const signature = JSON.stringify([store.state.history, store.state.settings.lang]);
  if (signature !== historySignature) {
    $('#history-list').innerHTML = [...store.state.history].sort((a,b) => Number(new Date(b.attemptedAt)) - Number(new Date(a.attemptedAt))).slice(0,100).map(h => `<li class="history-item"><div><a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer" data-history-url="${esc(h.url)}" data-history-name="${esc(h.name)}">${esc(h.name)}</a><small>${esc(h.url)}</small></div><small>${esc(t('launchAttempt'))}<br>${esc(formatTime(h.attemptedAt))}</small></li>`).join('');
    historySignature = signature;
  }
  $('#history-empty').hidden = store.state.history.length > 0;
}

function reducedEffects(): boolean {
  const mode = store.state.settings.performance;
  const memory = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
  return motionQuery.matches || document.hidden || mode === 'battery' || (mode === 'auto' && ((memory !== undefined && memory <= 4) || (battery !== undefined && !battery.charging && battery.level <= .2)));
}

function applyPresentation(): void {
  const { theme, lang } = store.state.settings;
  const resolved = theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.reduced = String(reducedEffects());
  document.documentElement.dataset.visible = String(!document.hidden);
  document.documentElement.lang = lang;
  diagnosticPanel?.setLanguage(lang);
  localLibraryPanel?.setLanguage(lang);
  if (ownedRuntimeLab) ownedRuntimeLab.title = t('runtimeLab');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#080e18' : '#eff4f8');
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n as CopyKey); });
  $<HTMLInputElement>('#address').placeholder = t('addressPlaceholder');
  $('#section-name').textContent = t(view);
  $('#start-profile span').textContent = profiles.find(p=>p.id===activeId)?.name || t('profile');
  if (appLayout) $<HTMLInputElement>('#address').placeholder = 'https://';
  const tools = document.querySelector<HTMLElement>('[data-menu=tools] span');
  if (tools) tools.textContent = t(appLayout ? 'webTools' : 'appLayout');
  $<HTMLButtonElement>('[data-menu=size]').disabled = !panes.size;
  $('#theme-toggle').setAttribute('aria-label', t('theme'));
  $('#fullscreen').setAttribute('aria-label', t((desktop ? nativeFullscreen : document.fullscreenElement) ? 'exitFullscreen' : 'fullscreen'));
  $('#float-top').setAttribute('aria-label', t('toTop'));
  $<HTMLSelectElement>('#language').value = lang;
  $<HTMLSelectElement>('#theme').value = theme;
  $<HTMLSelectElement>('#input-method').value = window.WutKeyboard.useSystem ? 'system' : 'wut';
  $<HTMLSelectElement>('#performance').value = store.state.settings.performance;
  const fullscreen = $<HTMLButtonElement>('#fullscreen');
  fullscreen.disabled = !desktop && !document.fullscreenEnabled;
  fullscreen.title = t((desktop || document.fullscreenEnabled) ? 'fullscreen' : 'fullscreenUnavailable');
  switcher.label(t('floatingScreen'));
  $('#change-size').title = t('screenSize');
  $('#change-size').hidden = !panes.size;
  tabs.showStatus();
  $('#play-now').textContent = t('playWolves');
  $('#new-tab').title = t('newTab');
  $('#open-playground').title = t('playground');
  $('#choose-pane').title = t('chooseSite');
  compute.querySelector<HTMLOptionElement>('[value=local]')!.text = desktop ? 'Local' : t('localEmbed');
  panes.forEach(pane => {
    const note = pane.querySelector<HTMLElement>('[data-pane-note]')!;
    if (pane.dataset.kind === 'lab') note.textContent = t('embedOwn');
    if (pane.dataset.kind === 'embed') note.textContent = t('embedUnknown');
    pane.querySelector<HTMLElement>('[data-close-pane]')!.setAttribute('aria-label', t('closePane'));
  });
}

function renderMetrics(): void {
  const memory = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
  $('#metric-cores').textContent = typeof navigator.hardwareConcurrency === 'number' ? String(navigator.hardwareConcurrency) : t('unavailable');
  $('#metric-memory').textContent = typeof memory === 'number' ? `≈ ${memory} GiB` : t('unavailable');
  $('#metric-visibility').textContent = t(document.hidden ? 'hidden' : 'visible');
  $('#metric-effects').textContent = t(reducedEffects() ? 'reduced' : 'normal');
  $('#metric-battery').textContent = battery ? `${Math.round(battery.level * 100)}%${battery.charging ? ` · ${t('charging')}` : ''}` : t('unavailable');
}

async function readBattery(): Promise<void> {
  if (batteryRequested) return;
  batteryRequested = true;
  const n = navigator as Navigator & {getBattery?: () => Promise<BatteryState>};
  if (!n.getBattery) return;
  try {
    battery = await n.getBattery();
    for (const event of ['levelchange','chargingchange']) battery.addEventListener(event, () => { applyPresentation(); renderMetrics(); });
    applyPresentation(); renderMetrics();
  } catch { /* Optional browser capability remains unavailable. */ }
}

function renderPwa(): void {
  if (desktop) return;
  const s = pwa.state;
  $('#install-top').hidden = !s.installAvailable || s.context.runningAsApp || s.installationReported;
  $('#install-settings').hidden = !s.installAvailable || s.context.runningAsApp || s.installationReported;
  $('#update-banner').hidden = !s.updateAvailable || dismissedUpdate;
  $('#apply-update').hidden = !s.updateAvailable;
  $('#install-context').textContent = t(s.context.runningAsApp ? 'installContextApp' : s.context.fullscreenElement || s.context.displayMode === 'fullscreen' ? 'installContextFullscreen' : s.context.displayMode === 'browser' ? 'installContextBrowser' : 'installContextUnknown');
  $('#install-reported').hidden = !s.installationReported;
  $('#pwa-status').textContent = [s.offlineReady ? t('offlineReady') : t(s.supported ? 'offlinePreparing' : 'offlineUnavailable'), s.error ?? ''].filter(Boolean).join(' · ');
  $<HTMLButtonElement>('#check-update').disabled = !s.supported;
}

function render(): void {
  applyPresentation(); renderProfiles(); renderPanes(); renderCards(); renderHistory(); renderMetrics(); renderPwa();
  $('#storage-warning').hidden = store.status !== 'blocked';
  $('#storage-error').textContent = store.error?.message ?? '';
  $('#offline-notice').hidden = navigator.onLine;
  for (const selector of ['#add-site','#save-address','#language','#theme','#performance','#import-data','#export-data','#clear-history']) {
    ($<HTMLButtonElement | HTMLSelectElement>(selector)).disabled = store.status !== 'ready';
  }
  $('#workspace-empty').hidden = panes.size > 0;
  $('#start-shortcuts').hidden = panes.size > 0 || !appLayout;
}

function requestPane(url: string, name: string, target = compute.value, cardId?: string): void {
  if (target === 'external') {
    window.open(url, '_blank', 'noopener,noreferrer');
    record(url, name, cardId);
    return;
  }
  if (target === 'local' && !supportsLocal) { toast(t('tabUnavailable')); return; }
  if (target !== 'lab' && !(target === 'local' && desktop) && !url.startsWith('https://')) {
    toast(t('embedHttps')); return;
  }
  // A saved card may already have a live desktop partition. Additional opens
  // always get their own partition, including a second copy of the same game.
  const inUse = cardId && [...panes.values()].some(p => p.dataset.instance === cardId && p.dataset.target === target);
  addPane(url, name, target, undefined, inUse ? undefined : cardId);
}

const numberKey = (id: string) => 'wut.pane.number.' + id;
function sessionNumber(id: string, existing: Map<string, HTMLElement>): string {
  const used = new Set([...existing.values()].map(p => p.dataset.sessionNumber));
  try {
    const saved = (desktop ? localStorage : sessionStorage).getItem(numberKey(id));
    if (saved && /^[1-9][0-9]*$/.test(saved) && Number.isSafeInteger(Number(saved)) && !used.has(saved)) return saved;
  } catch { /* Memory-only mode. */ }
  let number = 1;
  while (used.has(String(number))) number++;
  try { (desktop ? localStorage : sessionStorage).setItem(numberKey(id), String(number)); } catch {}
  return String(number);
}

const isGameAddress = (url:string) => /^https:\/\/(?:[a-z0-9-]+\.)*wolvesville\.com(?=[:/?#]|$)/i.test(url);
function addPane(url: string, name: string, target: string, restored?: { id: string; launcherId: string; instance?: string; size?:string; resumeHost?:string }, instance = restored?.instance, defer = false, game = false): void {
  const id = restored?.id ?? crypto.randomUUID();
  const group = restored?.launcherId ?? activeId;
  if (!profiles.some(p => p.id === group)) return;
  const session = launcherSession(group);
  if (session.panes.has(id)) return;
  const pane = document.createElement('article');
  pane.className = 'pane';
  pane.dataset.sessionNumber = sessionNumber(id, session.panes);
  if (instance) pane.dataset.instance = instance;
  if (restored?.resumeHost) pane.dataset.resumeHost = restored.resumeHost;
  pane.dataset.target = target;
  pane.dataset.launcherId = group;
  if (!desktop && isGameAddress(url)) {
    if (appLayout) pane.dataset.wolvesville = '1';
    pane.dataset.size = restored?.size ?? '360x800';
  }
  pane.hidden = group !== activeId;
  const source = target === 'local' || target === 'lab' ? 'Local' :
    [...compute.options].find(o => o.value === target)?.dataset.device || 'Cloud';
  const cloud = target !== 'local' && target !== 'lab';
  pane.innerHTML = `<div class="pane-head"><div class="pane-label">
    <strong>${esc(source)} · ${esc(name)}</strong><small title="${esc(url)}">${esc(url)}</small></div>
    ${cloud ? `<button type="button" class="icon" data-connection aria-expanded="false">${desktop ? glyph('M7 19h11a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12-1A5 5 0 0 0 7 19Z') : qualityIcon}${text('paneConnection','span','class="sr-only"')}</button>` : ''}
    ${cloud || (desktop && target === 'local') ? `<button type="button" class="icon" data-keys>${glyph('M2 5h20v14H2z M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1 M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1 M8 15h8')}${text('paneKeyboard','span','class="sr-only"')}</button>` : ''}
    ${target === 'local' && !desktop ? `<a class="button icon" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-pane-url="${esc(url)}" aria-label="${esc(t('externalTab'))}">${glyph('M6 18 18 6H8m10 0v10')}</a>` : ''}
    <button class="icon" data-close-pane="${id}" aria-label="${esc(t('closePane'))}">${glyph('M6 6l12 12M18 6 6 18')}</button>
    </div><p class="pane-note" data-pane-note></p>`;
  const label = pane.querySelector<HTMLElement>('.pane-label')!;
  label.tabIndex = 0; label.setAttribute('role','button');
  label.onclick = () => focusPane(id);
  label.onkeydown = event => { if (['Enter',' '].includes(event.key)) { event.preventDefault(); focusPane(id); } };
  pane.querySelector('[data-keys]')?.addEventListener('click', () => tabs.command(pane, 'keyboard'));
  const attach = () => {
    deferred.delete(pane);
    pane.querySelector('.resume-tab')?.remove();
    tabs.attach(pane, id, group, url, target, !!restored);
    if (target === 'local' && (game || isGameAddress(url))) {
      const [w,h] = (pane.dataset.size || '360x800').split('x').map(Number);
      setLocalSize(pane,w,h);
    } else if (cloud) rememberGame(pane);
  };
  if (game) pane.dataset.game = '1';
  if (defer || !url) {
    pane.dataset.tabId = id;
    pane.dataset.kind = url ? 'deferred' : 'blank';
    pane.dataset.url = url;
    if (url) {
      deferred.set(pane,attach);
      const resume = document.createElement('button');
      resume.className='resume-tab';
      resume.textContent=t(restored?.resumeHost ? 'resumeTab' : 'openTabNow');
      resume.onclick=()=>focusPane(id);
      pane.append(resume);
    }
  } else attach();
  $('#panes').append(pane);
  session.panes.set(id, pane);
  if (!defer && group === activeId && (appLayout || panes.size > 2 || focusedPane)) focusedPane = id;
  if (!restored) {
    $<HTMLInputElement>('#address').blur();
    navigate('workspace');
  }
}

function playApp(tab:GameTab, pin?:{id:string;launcherId:string}, grid=false) {
  const group = pin?.launcherId ?? activeId;
  if (!profiles.some(p=>p.id===group)) return;
  const session = launcherSession(group);
  const openedFromNewTab = !!document.querySelector('#dialog[open] #new-tab-fields');
  if (!pin) {
    window.WutKeyboard.hide();
    $<HTMLDialogElement>('#dialog').close();
    cloudPanel.open = false;
    for (const [id,pane] of session.panes) {
      if (pane.dataset.target===tab.host && pane.dataset.device===tab.device && pane.dataset.appKey===tab.key) {
        const player = players.get(pane);
        if (!grid && player && currentPane()===pane && !pin && !pane.hidden && openedFromNewTab) {
          player.add();
          return id;
        }
        player?.update(tab);
        saveAppTab(id,group,tab);
        if (!grid) { navigate('workspace'); focusPane(id); }
        return id;
      }
    }
  }
  const id = pin?.id ?? crypto.randomUUID();
  if (session.panes.has(id)) return;
  const pane = document.createElement('article');
  pane.className = 'pane';
  Object.assign(pane.dataset, {kind:'app',copy:String(!!tab.independent),tabId:id,launcherId:group,target:tab.host,device:tab.device,
    appKey:tab.key,sessionNumber:sessionNumber(id,session.panes)});
  pane.innerHTML = '<div class="pane-head"><div class="pane-label"><strong></strong></div>' +
    '<button class="icon" data-close-pane="'+id+'" aria-label="'+esc(t('closePane'))+'">'+glyph('M6 6l12 12M18 6 6 18')+'</button></div>';
  pane.dataset.caption=tab.name;
  if (!desktop) {
    const badge=document.createElement('button');
    badge.type='button'; badge.dataset.connection=''; badge.innerHTML=qualityIcon;
    pane.querySelector('[data-close-pane]')!.before(badge);
  }
  pane.querySelector('strong')!.textContent = tab.label+' · '+tab.name;
  pane.querySelector<HTMLElement>('.pane-label')!.onclick = ()=>focusPane(id);
  pane.hidden = !!pin;
  session.panes.set(id,pane);
  $('#panes').append(pane);
  players.set(pane,appPlayer(pane,tab,tabs.sendApp,()=>tabs.hostApps(tab.host),()=>playWolves(tab.host),()=>{
    if (focusedPane || !tab.independent) focusPane(id);
    else { selectedCopy=id; displayPlayers(); picture?.select(pane); }
  },()=>addGameScreen(tab,tabs.sendApp,()=>{
    if (activeId!==group || panes.get(id)!==pane || pane.hidden || view!=='workspace') return;
    return [...panes.values()].filter(p=>!p.hidden && p.dataset.target===tab.host && p.dataset.device===tab.device)
      .map(p=>p.dataset.appKey!);
  },copies=>{
    const space=split.snapshot(focusedPane);
    const ids=copies.map(copy=>playApp(copy,undefined,true)).filter((key):key is string=>!!key);
    if (ids.length<2) return;
    selectedCopy=ids[0];
    const keep=ids.includes(id) ? space.ids : space.ids.filter(key=>key!==id);
    split.restore({ids:[...new Set([...keep,...ids])],ratio:space.ratio});
  })));
  if (!pin) {
    saveAppTab(id,group,tab);
    if (!grid) { focusedPane = id; navigate('workspace'); }
  }
  return id;
}

async function restoreTabs() {
  // Restored games wait for a tap before opening an Android window.
  for (const pin of savedAppTabs()) playApp(pin.tab,pin);
  const games = !desktop && appLayout ? savedGames() : new Map<string,never>();
  for (const item of await tabs.saved()) {
    const pin = games.get(item.id);
    games.delete(item.id);
    addPane(item.url, pin ? 'Wolvesville' : new URL(item.url).hostname, item.target,
      {...item, size:pin?.size}, undefined, !!item.cold, !!pin);
  }
  // Older pins can predate the encrypted resume store. A routing ID alone
  // must never reopen a different host or claim to restore a lost login.
  for (const pin of [...games.values()].sort((a,b)=>a.number-b.number)) {
    if (pin.target === 'local' && !supportsLocal) continue;
    addPane(gameAddress,'Wolvesville',pin.target,pin,undefined,true,true);
    if (pin.target !== 'local') {
      const pane=sessions.get(pin.launcherId)?.panes.get(pin.id);
      const attach=pane && deferred.get(pane);
      if (pane && attach) deferred.set(pane,()=>confirmAction(t('missingSession'),t('legacyTabWarning'),()=>{
        if (pane.isConnected && panes.get(pin.id)===pane) { attach(); renderPanes(); }
      },t('openTabNow')));
    }
  }
  if (desktop) {
    try {
      for (const tab of await desktop.load()) {
        addPane(validateUrl(tab.url), tab.title || new URL(tab.url).hostname, 'local', tab);
        tabs.nativeState(tab);
      }
    } catch { toast(t('tabUnavailable')); }
  }
  if (!desktop) for (const [id,group] of sessions) {
    restoreOrder(id,group.panes);
    split.reorder(group.panes);
  }
  if (panes.size && view === 'home' && !$<HTMLInputElement>('#address').value) navigate('workspace');
  else render();
}

function choosePane(): void {
  const cards = orderedCards();
  showDialog(t('chooseSite'), `<div class="field"><label for="pane-site">${esc(t('savedLabel'))}</label><select name="card" id="pane-site" required>${cards.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>`, data => {
    const card = store.state.cards.find(c=>c.id===data.get('card'));
    if(card) requestPane(card.url,card.name,compute.value,card.id);
  },t('embed'));
}

function requestUpdate(): void {
  confirmAction(t('updateReady'),t('updateBody'), async () => {
    // Updates may contain the reader for a newer schema. Never require an old
    // store instance to read or rewrite incompatible data before updating code.
    try {
      // Finish pending encrypted writes across all profiles before replacing this document.
      const pending:Promise<unknown>[] = [];
      for (const [profile,group] of sessions) {
        if (!desktop) saveOrder(profile,group.panes);
        for (const pane of group.panes.values()) {
          if (pane.dataset.kind !== 'cloud') continue;
          const receiver=pane.querySelector('iframe')?.contentWindow?.wutTab;
          if (receiver?.checkpoint) pending.push(receiver.checkpoint());
        }
      }
      await Promise.all(pending);
      selectProfile(activeId);
      if (await pwa.activateUpdate()) location.reload(); else toast(t('noUpdate'));
    }
    catch { toast(t('updateFailed')); }
  },t('updateNow'));
}

async function reorderTo(dragged: string, target: string): Promise<void> {
  const source = store.state.cards.find(c=>c.id===dragged);
  const dest = store.state.cards.find(c=>c.id===target);
  if(!source || !dest || source.pinned !== dest.pinned) return;
  // Explicit user reordering; each committed step rereads the latest transaction state.
  const owner = store;
  for (let n = 0; owner === store && n < store.state.cards.length; n++) {
    const ids = store.state.cards.filter(c=>c.pinned===source.pinned).map(c=>c.id);
    const from=ids.indexOf(dragged), to=ids.indexOf(target);
    if(from<0||to<0||from===to) break;
    await store.moveCard(dragged,from<to?'down':'up');
    if(Math.abs(from-to)===1) break;
  }
}

document.addEventListener('click', event => {
  const element = event.target instanceof Element ? event.target : null;
  if (!element) return;
  const button = element.closest<HTMLElement>('[data-nav],[data-card-action],[data-filter],[data-launch],[data-history-url],[data-close-pane],[data-pane-url],[data-update],[data-home],[data-cancel]');
  if(!button) return;
  if(button.dataset.nav) { navigate(button.dataset.nav as View); return; }
  if(button.hasAttribute('data-home')) { event.preventDefault(); navigate('home'); return; }
  if(button.dataset.filter) { filter=button.dataset.filter as typeof filter; renderCards(); return; }
  if(button.hasAttribute('data-cancel')) { $<HTMLDialogElement>('#dialog').close(); return; }
  if(button.hasAttribute('data-update')) { requestUpdate(); return; }
  if(button.dataset.launch) { const c=store.state.cards.find(c=>c.id===button.dataset.launch); if(c) { event.preventDefault(); if (appLayout) newTab(c); else requestPane(c.url,c.name,compute.value,c.id); } return; }
  if(button.dataset.historyUrl) { event.preventDefault(); requestPane(button.dataset.historyUrl,button.dataset.historyName||new URL(button.dataset.historyUrl).hostname); return; }
  if(button.dataset.paneUrl) { record(button.dataset.paneUrl,new URL(button.dataset.paneUrl).hostname); return; }
  if(button.dataset.closePane) {
    const id=button.dataset.closePane;
    confirmAction(t('closePane'), t('closePaneBody'), () => {
      const pane = panes.get(id);
      if (!pane) return;
      native.close(pane);
      players.get(pane)?.close();
      players.delete(pane);
      forgetAppTab(id);
      const closing = pane.dataset.kind==='deferred' ? tabs.forgetResume(pane) :
        ['blank','app','native'].includes(pane.dataset.kind!) ? undefined : tabs.command(pane, 'close');
      panes.delete(id);
      if (!desktop) saveOrder(activeId,panes);
      forgetGame(id);
      if (!desktop) removeFromWorkspaces(activeId,id);
      try { (desktop ? localStorage : sessionStorage).removeItem(numberKey(id)); } catch {}
      if (focusedPane === id) focusedPane = [...panes.keys()].at(-1) ?? '';
      // Keep Direct's transport alive until the close has reached the host.
      pane.hidden = true;
      if (closing) {
        const timeout = window.setTimeout(() => pane.remove(), 5000);
        void closing.finally(() => { clearTimeout(timeout); pane.remove(); });
      } else pane.remove();
      render();
    }, t('closePane'));
    return;
  }
  const c=store.state.cards.find(c=>c.id===button.dataset.cardId);
  if(!c) return;
  switch(button.dataset.cardAction) {
    case 'clone': void commit(()=>store.cloneCard(c.id), 'saved'); break;
    case 'pin': void commit(()=>store.updateCard(c.id,{pinned:!c.pinned})); break;
    case 'favorite': void commit(()=>store.updateCard(c.id,{favorite:!c.favorite})); break;
    case 'edit': editCard(c); break;
    case 'remove': confirmAction(t('remove'),t('removeBody'),()=>commit(()=>store.removeCard(c.id),'removed'),t('remove')); break;
    case 'up': case 'down': void commit(()=>store.moveCard(c.id,button.dataset.cardAction as 'up'|'down')); break;
    case 'embed': requestPane(c.url,c.name); break;
  }
});

$('#cards').addEventListener('dragstart', event => { const e=event as DragEvent; const c=(e.target as Element).closest<HTMLElement>('.card'); if(c && store.status==='ready') {dragId=c.dataset.cardId!;e.dataTransfer?.setData('text/plain',dragId);c.classList.add('dragging');} });
$('#cards').addEventListener('dragover', event => { if(dragId) event.preventDefault(); });
$('#cards').addEventListener('drop', event => { event.preventDefault();const target=(event.target as Element).closest<HTMLElement>('.card')?.dataset.cardId; if(dragId&&target&&dragId!==target) void commit(()=>reorderTo(dragId!,target));dragId=null; });
$('#cards').addEventListener('dragend',()=>{dragId=null;document.querySelectorAll('.dragging').forEach(e=>e.classList.remove('dragging'));});
$('#show-legacy').addEventListener('click', () => {
  const section = $('#legacy-play');
  section.hidden = !section.hidden;
  $('#show-legacy').setAttribute('aria-expanded', String(!section.hidden));
});
$('#use-auto').addEventListener('click', () => {
  compute.value = 'auto';
  compute.dispatchEvent(new Event('change'));
  $<HTMLDetailsElement>('#cloud-play').open = false;
  compute.focus();
});
const menu = $<HTMLDialogElement>('#app-menu');
const cloudPanel = $<HTMLDetailsElement>('#cloud-play');
// Only move the selected settings or library controls. Moving a live iframe
// between containers destroys its document on Safari.
const subPanel = $<HTMLDialogElement>('#sub-panel');
let restorePanel: (() => void) | undefined;
$('#open-isolation').onclick = () => showPanel('privacy');
function showPanel(action: 'settings'|'profiles'|'library'|'layouts'|'monitor'|'privacy') {
  restorePanel?.();
  const titles = {privacy:'isolationTitle',profiles:'profile',library:'yourGames',settings:'settings',layouts:'workspaces',monitor:'monitor'} as const;
  const title = $('#sub-title');
  title.dataset.i18n = titles[action];
  title.textContent = t(titles[action]);
  const content = $('#sub-content');
  if (action === 'privacy') {
    content.append(privacyPanel({
      thai:store.state.settings.lang === 'th', desktop:!!desktop,
      active:currentPane()?.dataset.kind,
      profiles:profiles.map(p=>({label:profileName(p), panes:[...sessions.get(p.id)?.panes.values() ?? []]}))
    }));
    restorePanel = () => {content.replaceChildren(); restorePanel = undefined;};
  } else if (action === 'layouts') {
    const owner = panes;
    content.append(workspacePanel({
      profile:activeId, panes, t, current:split.snapshot(focusedPane), confirm:confirmAction,
      open(space) {
        if (panes !== owner) return;
        subPanel.close();
        // Reuse every running iframe. Only an explicit Open may start an unstarted tab.
        for (const id of space.ids) {
          const pane = panes.get(id);
          if (pane) deferred.get(pane)?.();
        }
        split.restore(space);
      }
    }));
    restorePanel = () => { content.replaceChildren(); restorePanel = undefined; };
  } else {
    const panel = action === 'monitor' ? $('#metric-cores').closest('details')! :
      $(action === 'profiles' ? '.profiles' : action === 'library' ? '#saved-section' : 'section[data-views=settings]');
    const anchor = document.createComment(action);
    panel.before(anchor);
    const wasOpen = panel instanceof HTMLDetailsElement && panel.open;
    if (panel instanceof HTMLDetailsElement) panel.open = true;
    content.append(panel);
    panel.hidden = false;
    restorePanel = () => {
      anchor.replaceWith(panel);
      if (panel instanceof HTMLDetailsElement) panel.open = wasOpen;
      if (panel.dataset.views) panel.hidden = !panel.dataset.views.split(' ').includes(view);
      restorePanel = undefined;
    };
    if (action === 'settings' || action === 'monitor') void readBattery();
    if (action === 'profiles') updateProfileCounts();
  }
  subPanel.showModal();
  picture?.refresh();
  title.focus();
  subPanel.scrollTop = 0;
}
subPanel.onclose = () => { if (!subPanel.open) restorePanel?.(); };
function backToMenu() {
  subPanel.close();
  window.WutKeyboard.hide();
  menu.showModal();
}
$('#menu-back').onclick = backToMenu;
subPanel.oncancel = event => { event.preventDefault(); backToMenu(); };

function playWolves(target = compute.value, defer = false) {
  const choice = [...compute.options].find(o => o.value === target && !o.disabled);
  if (!choice) { toast(t('tabUnavailable')); return; }
  window.WutKeyboard.hide();
  cloudPanel.open = false;
  const saved = store.state.cards.find(c => c.id === 'wolvesville' && c.url === gameAddress);
  if (target === 'external') { requestPane(gameAddress, 'Wolvesville', target, saved?.id); return; }
  const inUse = saved && [...panes.values()].some(p => p.dataset.instance === saved.id && p.dataset.target === target);
  addPane(gameAddress, 'Wolvesville', target, undefined, inUse ? undefined : saved?.id, defer, true);
}

function newTab(card?:Card) {
  window.WutKeyboard.hide();
  subPanel.close();
  const active = currentPane() ?? (!focusedPane && view==='workspace' ? panes.get(selectedCopy) : undefined);
  const playing = !card && active && !active.hidden ? players.get(active) : undefined;
  const sources = [...compute.options].map(option =>
    '<label><input type="radio" name="target" value="' + esc(option.value) + '"' +
    (option.value === compute.value ? ' checked' : '') + (option.disabled ? ' disabled' : '') + '>' +
    esc(option.textContent) + '</label>').join('');
  showDialog(t('newTab'),
    '<div id="new-tab-fields"><section class="new-address">' +
    (playing ? '<button type="button" id="new-game-screen" class="primary">'+esc(addScreenLabel()+' · '+playing.tab.name)+'</button>' : '') +
    (card ? '' : '<div class="new-pair"><button type="button" id="new-site">เปิดเว็บไซต์</button><button type="button" id="new-web-game">เปิดเกมเว็บ</button></div>') +
    (card ? '' : '<button type="button" id="new-wolves">' + wolfIcon + esc(t('playWolves')) + '</button>') +
    '<input aria-label="HTTPS URL" placeholder="HTTPS URL" id="new-url" name="url" inputmode="url" autocomplete="off" maxlength="2048" value="' +
    esc(card?.url) + '"' + (card ? ' readonly' : '') + '>' +
    '<label><input type="checkbox" role="switch" name="game"' + (card && isGameAddress(card.url) ? ' checked' : '') + '>' + esc(t('protectGame')) + '</label>' +
    '<label><input type="checkbox" role="switch" name="defer">' + esc(t('deferred')) + '</label>' +
    '<div class="new-pair"><button type="button" id="new-scan">' + scanIcon + esc(t('scanNow')) + '</button>' +
    '<button type="button" id="new-image">' + esc(t('directQR')) + '</button></div>' +
    '<button type="button" id="new-pair">' + esc(t('pairingOptions')) + '</button></section>' +
    '<section class="new-device"><strong>' + esc(t('independent')) + '</strong>' + sources +
    '<small>' + esc(t('localScope')) + '</small>' +
    (card ? '' : '<button type="button" id="native-open" class="primary">เปิดเกม Android</button>'+
      '<button type="button" id="native-connect">เชื่อมต่อโฮสต์ Native · HTTPS</button>') +
    '<div id="new-games" class="app-links"></div>' +
    '<button type="button" id="new-apps">' + esc(t('hostApps')) + '</button>' +
    '<button type="button" id="new-cloud">' + esc(t('cloudTitle')) + '</button></section></div>',
    data => {
      const raw = String(data.get('url') || '').trim();
      const target = String(data.get('target') || '');
      if (!target || ![...compute.options].some(o => o.value === target && !o.disabled)) { toast(t('tabUnavailable')); return; }
      if (!raw && target === 'local') { addPane('', t('newTab'), 'local', undefined, undefined, false, data.has('game')); return; }
      let url: string;
      try { url = userUrl(raw); } catch { toast(t('invalidUrl')); return; }
      if (target === 'external') { requestPane(url, card?.name || new URL(url).hostname, target, card?.id); return; }
      if (!url.startsWith('https://')) { toast(t('embedHttps')); return; }
      addPane(url, card?.name || new URL(url).hostname, target, undefined, card?.id, data.has('defer'), data.has('game'));
    },t('openTab'));
  const dialog = $<HTMLDialogElement>('#dialog');
  const selectedTarget = () => document.querySelector<HTMLInputElement>('#new-tab-fields input[name=target]:checked')?.value;
  const shortcut = document.querySelector<HTMLButtonElement>('#new-wolves');
  if (shortcut) shortcut.onclick = () => {
    const target = selectedTarget();
    if (!target) return;
    const defer = $<HTMLInputElement>('#new-tab-fields input[name=defer]').checked;
    dialog.close();
    playWolves(target, defer && target !== 'external');
  };
  if(!card){
    if (playing) $('#new-game-screen').onclick=()=>{dialog.close();playing.add();};
    $('#native-open').onclick=()=>{
      const host=selectedTarget();
      dialog.close();
      if (host && /^[a-f0-9]{64}$/.test(host)) hostApps(host);
      else void openNative();
    };
    $('#native-connect').onclick=()=>{dialog.close();void openNative();};
    for(const id of ['#new-site','#new-web-game']) $(id).onclick=()=>{
      $<HTMLInputElement>('#new-tab-fields input[name=game]').checked=id==='#new-web-game';
      $('#new-url').focus();
    };
  }
  $('#new-apps').onclick = () => { dialog.close(); hostApps(selectedTarget()); };
  $('#new-cloud').onclick = () => { dialog.close(); cloudPanel.open = true; };
  $('#new-pair').onclick = () => {
    dialog.close();
    cloudPanel.open = true;
    $<HTMLDetailsElement>('#manual-pair').open = true;
    $('#direct-code').focus();
  };
  $('#new-scan').onclick = () => { dialog.close(); $('#scan-now').click(); };
  $('#new-image').onclick = () => { dialog.close(); cloudPanel.open = true; $('#direct-qr').click(); };
  const field = $<HTMLInputElement>('#new-url');
  const update = () => {
    const target = document.querySelector<HTMLInputElement>('#new-tab-fields input[name=target]:checked');
    void tabs.shortcuts();
    field.required = target?.value !== 'local';
    if (shortcut) shortcut.disabled = !target || target.disabled;
    const external = target?.value === 'external';
    for (const input of document.querySelectorAll<HTMLInputElement>('#new-tab-fields input[type=checkbox]')) input.disabled = external;
  };
  $('#new-tab-fields').onchange = update;
  update();
}

function bindTabActions(button:HTMLButtonElement, pane:HTMLElement, id:string) {
  let timer = 0, x = 0, y = 0;
  const cancel = () => clearTimeout(timer);
  const show = () => {
    cancel();
    if (!button.isConnected || panes.get(id) !== pane || button.dataset.held) return;
    button.dataset.held = '1';
    const panel = document.createElement('dialog');
    panel.className = 'room-dialog';
    panel.id = 'tab-actions';
    const header = document.createElement('h2');
    header.textContent = t('tabActions');
    const name = document.createElement('p');
    name.textContent = tabName(pane);
    panel.append(header,name);
    const item = (key:CopyKey, act:()=>void) => {
      const row = document.createElement('button');
      row.textContent = t(key);
      row.onclick = () => { panel.close(); if (panes.get(id) === pane) act(); };
      panel.append(row);
    };
    item('open',()=>focusPane(id));
    if (picture && ['cloud','app','embed'].includes(pane.dataset.kind!)) item('quality',()=>picture.show(pane));
    item('splitLabel',split.show);
    if (pane.dataset.kind === 'cloud') {
      if (desktop) item('paneConnection',()=>{ focusPane(id); pane.querySelector<HTMLButtonElement>('[data-connection]')?.click(); });
      item('paneKeyboard',()=>{ focusPane(id); tabs.command(pane,'keyboard'); });
    }
    if (pane.dataset.kind === 'cloud' || pane.dataset.kind === 'embed')
      item('screenSize',()=>{ if (desktop) focusPane(id); quick.chooseSize(pane); });
    if (!desktop) {
      item('renameTab',()=>{
        showDialog(t('renameTab'),`<div class="field"><label for="tab-alias">${esc(t('name'))}</label>
          <input id="tab-alias" name="alias" maxlength="40" autocomplete="off" value="${esc(pane.dataset.alias ?? '')}" placeholder="${esc(caption(pane))}"></div>`,data=>{
          const next=String(data.get('alias') ?? '').replace(/[\p{C}]/gu,'').trim().slice(0,40);
          if (next) pane.dataset.alias=next; else delete pane.dataset.alias;
          saveOrder(activeId,panes); renderPanes();
        },t('save'));
        $<HTMLInputElement>('#tab-alias').select();
      });
      const move=(step:-1|0|1)=>{
        moveTab(panes,pane,step); saveOrder(activeId,panes);
        split.reorder(); renderPanes();
      };
      item(pane.dataset.pin?'unpinTab':'pinTab',()=>move(0));
      const order=[...panes.values()], index=order.indexOf(pane);
      if (index>0 && order[index-1].dataset.pin===pane.dataset.pin) item('moveLeft',()=>move(-1));
      if (index+1<order.length && order[index+1].dataset.pin===pane.dataset.pin) item('moveRight',()=>move(1));
    }
    if (pane.dataset.url && pane.dataset.kind !== 'lab') item('save',()=>editCard(undefined,pane.dataset.url));
    item('closePane',()=>pane.querySelector<HTMLButtonElement>('[data-close-pane]')!.click());
    item('cancel',()=>{});
    panel.onclose = () => panel.remove();
    document.body.append(panel);
    panel.showModal();
  };
  button.title = t('holdTab');
  button.oncontextmenu = e => { e.preventDefault(); show(); };
  button.onpointerdown = e => {
    delete button.dataset.held;
    if (!e.isPrimary || e.button !== 0) return;
    x=e.clientX; y=e.clientY;
    timer=window.setTimeout(show,550);
  };
  button.onpointermove = e => { if (Math.hypot(e.clientX-x,e.clientY-y)>7) cancel(); };
  button.onpointerup = button.onpointerleave = button.onpointercancel = cancel;
  button.onkeydown = e => { if (e.key === 'ContextMenu' || e.key === 'F10' && e.shiftKey) { e.preventDefault(); delete button.dataset.held; show(); } };
}

const installer = $('#host-installer');
// Pin the reviewed Host independently of the Pages branch and Web build.
declare const __HOST_REVISION__: string;
declare const __HOST_SHA__: string;
const hostRevision = __HOST_REVISION__;
if (/^https:\/\/([a-z0-9-]+\.)?wut-browser-web\.pages\.dev$/.test(location.origin)) {
  const command = installer.querySelector('textarea')!;
  const src = 'https://raw.githubusercontent.com/thanawutmalirum29-creator/Wut-Browser/' + hostRevision + '/cloud/bootstrap.sh';
  // Verify the full file before invoking Bash, including on a truncated download.
  command.value = `(set -eu; f=$(mktemp); trap 'unlink "$f"' EXIT; curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 -o "$f" ${src}; echo "${__HOST_SHA__}  $f" | sha256sum -c -; bash "$f" ${hostRevision} ${location.origin})`;
  installer.hidden = false;
  $('#copy-install').onclick = async () => {
    try { await navigator.clipboard.writeText(command.value); toast(t('copiedSetup')); }
    catch { command.select(); }
  };
}
function expand(button: HTMLElement, expanded: boolean) {
  $('#' + button.getAttribute('aria-controls')).hidden = !expanded;
  button.setAttribute('aria-expanded', String(expanded));
}
for (const control of [$('#show-installer'), $('#show-report')]) {
  control.onclick = () => expand(control, control.getAttribute('aria-expanded') !== 'true');
}
function dismissCloud(event: Event) {
  event.preventDefault();
  cloudPanel.open = false;
}
$('#close-cloud').onclick = dismissCloud;
$('#cloud-shade').onclick = dismissCloud;
cloudPanel.addEventListener('toggle', () => {
  $('#cloud-shade').hidden = !cloudPanel.open;
  if (cloudPanel.open) {
    cloudPanel.scrollTop = 0;
    window.WutKeyboard.hide();
  } else {
    $<HTMLInputElement>('#direct-code').value = '';
  }
});
$('#scan-now').onclick = () => tabs.scan();
$('#home-play').onclick = () => playWolves();
$('#home-screens').onclick = () => { navigate('workspace'); split.show(); };
$('#home-layouts').onclick = () => { navigate('workspace'); showPanel('layouts'); };
$('#start-profile').onclick = () => showPanel('profiles');
$('#start-new').onclick = () => newTab();
$('#start-library').onclick = () => showPanel('library');
$('#start-config').onclick = openSettings;
$('#start-cloud').onclick = () => { cloudPanel.open=true; };
$('#start-scan').onclick = () => tabs.scan();
$('#start-apps').onclick = () => hostApps();
$('#start-wolves').onclick = () => playWolves();
$('#play-now').onclick = () => {
  const id = tabs.tested();
  if (id) playWolves(id);
};
for (const sheet of document.querySelectorAll<HTMLDialogElement>('dialog.sheet')) {
  sheet.addEventListener('click', event => {
    if (event.target !== sheet) return;
    const box = sheet.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top) sheet.close();
  });
}
function hostApps(host = currentPane()?.dataset.target) {
  if (view !== 'workspace' && view !== 'home') navigate('home');
  tabs.hostApps(host);
}
function openSettings() {
  window.WutKeyboard.hide();
  if (appLayout) showPanel('settings');
  else navigate('settings');
}
$('#toolbar-settings').onclick = openSettings;
const quick = roomActions({
  settings:openSettings,
  adControl() {
    const label=document.createElement('label');
    label.className='ad-control';
    const toggle=adSwitch.cloneNode() as HTMLInputElement;
    toggle.id='quick-block-ads';
    toggle.checked=adSwitch.checked;
    toggle.onchange=()=>void syncAdFilter(toggle.checked);
    label.append(t('blockAds'),toggle);
    return label;
  },
  challenge() {
    const pane = currentPane();
    if (!pane || pane.hidden || pane.dataset.kind !== 'cloud') return;
    const receiver = pane.querySelector('iframe')?.contentWindow?.wutTab;
    const info = receiver?.info();
    if (!receiver || info?.status!=='Online' || typeof info.blockChallenge!=='boolean') return;
    const enabled = info.blockChallenge;
    return {enabled, toggle(title:string) {
      confirmAction(title, t('challengeWarning'),async()=>{
        if (pane!==currentPane() || pane.hidden || pane.querySelector('iframe')?.contentWindow?.wutTab!==receiver ||
            !(await receiver.changeChallenge(!enabled))) { toast(t('tabUnavailable')); return; }
        toast(t(enabled?'challengeAllowed':'challengeBlocked'));
      },t('tabReload'));
    }};
  },
  panes:()=>panes, current:()=>focusedPane, select:focusPane,
  workspace:()=>navigate('workspace'), notice:toast, apps:()=>hostApps(),
  quality:picture ? ()=>picture.show() : undefined,
  menu:()=>$('#open-menu').click(), split:()=>{ navigate('workspace'); split.show(); },
  game(mode) {
    if (mode==='exit') {
      if (document.body.classList.contains('floating-tabs')) switcher.exit();
      document.body.classList.remove('gaming','full-tabs');
      return;
    }
    navigate('workspace');
    if (mode==='floating') $('#floating-screen').click();
    else document.body.classList.add(mode==='plain'?'gaming':'full-tabs');
  }
});
$('#change-size').onclick = ()=>quick.chooseSize();
$('#host-apps-home').onclick = ()=>hostApps();
$('#host-apps-now').onclick = ()=>hostApps(tabs.tested());
$('#pick-layout').onclick = split.show;
$('#all-live').onclick = () => split.all();
$('#deck-menu').onclick = () => $('#open-menu').click();
$('#split-new').onclick = () => { $<HTMLDialogElement>('#split-sheet').close(); $('#new-tab').click(); };
$('#split-spaces').onclick = () => { $<HTMLDialogElement>('#split-sheet').close(); showPanel('layouts'); };
for (const jump of document.querySelectorAll<HTMLButtonElement>('[data-jump]')) {
  jump.onclick = () => {
    const id = jump.dataset.jump!;
    const target = id==='install-panel' && desktop ? $('#desktop-settings') : $('#'+id);
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  };
}
$('#open-menu').onclick = () => {
  window.WutKeyboard.hide();
  menu.showModal();
};
function gaming() {
  if (!panes.size) { navigate('workspace'); return; }
  navigate('workspace');
  document.body.classList.toggle('gaming');
}
menu.onclick = event => {
  const action = (event.target as Element).closest<HTMLElement>('[data-menu]')?.dataset.menu;
  if (!action) return;
  menu.close();
  if (action === 'privacy') return showPanel('privacy');
  if (action === 'tools') {
    appLayout = !appLayout;
    document.body.classList.toggle('app-layout', appLayout);
    try { localStorage.setItem(toolsKey, appLayout ? '0' : '1'); } catch { /* Session only. */ }
    navigate(appLayout ? 'workspace' : 'home');
  } else if (appLayout && (action === 'settings' || action === 'profiles' || action === 'library' || action === 'layouts' || action === 'monitor')) {
    showPanel(action);
  } else if (action === 'scan') tabs.scan();
  else if (action === 'apps') hostApps();
  else if (action === 'quality') picture?.show();
  else if (action === 'size') quick.chooseSize();
  else if (action === 'cloud' || action === 'diagnostics') {
    if (view !== 'workspace') navigate('home');
    cloudPanel.open = true;
    if (action === 'diagnostics') {
      if ($('#direct-report').hidden) tabs.diagnose();
      expand($('#show-report'), true);
      requestAnimationFrame(() => $('#direct-report').scrollIntoView({ block: 'start' }));
    }
  } else if (action === 'profiles') {
    navigate('home'); $('#profile-tabs [aria-selected=true]').focus();
  } else if (action === 'workspace') {
    navigate('workspace');
    if (appLayout || panes.size) split.show();
  } else if (action === 'lab') $('#open-playground').click();
  else if (action === 'gaming') gaming();
  else navigate(action as View);
};
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (cloudPanel.open) cloudPanel.open = false;
  else document.body.classList.remove('gaming','full-tabs');
});
$('#exit-game').onclick = gaming;
$('#test-host').addEventListener('click', () => {
  const id = tabs.tested();
  if (!id) return;
  $<HTMLDetailsElement>('#cloud-play').open = false;
  requestPane(new URL('direct-test/', document.baseURI).href, 'Wut · Input test', id);
});
$('#new-tab').addEventListener('click', () => {
  if (appLayout) newTab();
  else { navigate('home'); $('#address').focus(); }
});
$('#exit-tabs').onclick = () => document.body.classList.remove('full-tabs');
$('#cancel-address').onclick = () => { window.WutKeyboard.hide(); $('#address').blur(); syncAddress(); };
$('#address').onfocus = () => {
  if (appLayout && currentPane()) {
    const input = $<HTMLInputElement>('#address');
    input.value = currentPane()!.dataset.url ?? '';
    input.select();
  }
};
$('#address').onblur = () => {
  if (appLayout && currentPane()) requestAnimationFrame(syncAddress);
};
for (const button of document.querySelectorAll<HTMLElement>('[data-page]')) {
  button.onclick = () => { const pane = currentPane();
    if (pane && players.has(pane)) { if (button.dataset.page==='reload') players.get(pane)?.restart(); return; }
    if (pane) tabs.command(pane, button.dataset.page as 'back' | 'forward' | 'reload'); };
}
$('#address-form').addEventListener('submit',event=>{event.preventDefault();openAddress();});
$('#save-address').addEventListener('click',()=>{const url=readAddress();if(url)editCard(undefined,url);});
$('#add-site').addEventListener('click',()=>editCard());
$('#show-more').addEventListener('click',()=>{shown+=24;renderCards();});
$('#clear-history').addEventListener('click',()=>confirmAction(t('clearHistory'),t('clearHistoryBody'),()=>commit(()=>store.clearHistory()),t('clearHistory')));
$('#theme-toggle').addEventListener('click',()=>void commit(()=>store.updateSettings({theme:document.documentElement.dataset.theme==='dark'?'light':'dark'})));
const adSwitch = $<HTMLInputElement>('#block-ads');
async function syncAdFilter(value?: boolean) {
  const mirrors = () => document.querySelectorAll<HTMLInputElement>('#quick-block-ads');
  adSwitch.disabled = true;
  mirrors().forEach(toggle=>toggle.disabled=true);
  const last = value === undefined ? adSwitch.checked : !value;
  try {
    adSwitch.checked = await adPreference(value);
  } catch {
    adSwitch.checked = last;
    toast(t('storageProblem'));
  } finally {
    adSwitch.disabled = false;
    mirrors().forEach(toggle=>{toggle.checked=adSwitch.checked; toggle.disabled=false;});
  }
}
void syncAdFilter();
adSwitch.addEventListener('change', () => void syncAdFilter(adSwitch.checked));
window.addEventListener('storage', event => {
  if (!desktop && event.key === 'wut-ad-filter') void syncAdFilter();
});
$('#language').addEventListener('change',event=>void commit(()=>store.updateSettings({lang:(event.target as HTMLSelectElement).value as Language})));
$('#input-method').addEventListener('change', event => {
  window.WutKeyboard.selectSystem((event.target as HTMLSelectElement).value === 'system');
});
$('#theme').addEventListener('change',event=>void commit(()=>store.updateSettings({theme:(event.target as HTMLSelectElement).value as 'system'|'dark'|'light'})));
$('#performance').addEventListener('change',event=>{
  const mode=(event.target as HTMLSelectElement).value as 'auto'|'battery'|'balanced'|'performance';
  shown=mode==='battery'?8:mode==='performance'?48:mode==='auto'&&reducedEffects()?16:24;
  void commit(()=>store.updateSettings({performance:mode}));
});
$('#open-playground').addEventListener('click',()=>requestPane(new URL(`/lab/?pane=${panes.size+1}`,location.origin).href,'Wut Playground','lab'));
$('#open-owned-runtime').addEventListener('click',()=>navigate('runtime'));
$('#lab-info').addEventListener('click', () => $<HTMLDialogElement>('#lab-help').showModal());
$('#open-local-runtime-lab').addEventListener('click',()=>navigate('runtimeLab'));
$('#retry-local-runtime-lab').addEventListener('click',()=>{
  if (ownedRuntimeLabState !== 'failed' || !ownedRuntimeLab) return;
  ownedRuntimeLab.remove(); ownedRuntimeLab = null; ownedRuntimeLabState = 'idle'; showLocalRuntimeLab();
});
$('#choose-pane').addEventListener('click',choosePane);
$('#float-top').addEventListener('click',()=>$('#main').scrollTo({top:0,behavior:reducedEffects()?'instant':'smooth'}));
$('#fullscreen').addEventListener('click',()=>{const action=desktop ? desktop.fullscreen('toggle') : document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();void action.catch(()=>toast(t('fullscreenFailed')));});
document.addEventListener('fullscreenchange',applyPresentation);
if (desktop) {
  const updateFullscreen = (state: {window: boolean; website: boolean}) => {
    nativeFullscreen = state.window || state.website;
    applyPresentation();
  };
  desktop.onFullscreen(updateFullscreen);
  void desktop.fullscreen('get').then(updateFullscreen).catch(() => toast(t('fullscreenFailed')));
}
setupDelivery(() => panes.size === 0 && !document.fullscreenElement && !nativeFullscreen && !document.hidden);
$('#update-later').addEventListener('click',()=>{dismissedUpdate=true;renderPwa();});
$('#check-update').addEventListener('click',async()=>{toast(t('checkingUpdate'));try{await pwa.checkForUpdate();dismissedUpdate=false;renderPwa();toast(t(pwa.state.updateAvailable?'updateReady':'noUpdate'));}catch{toast(t('updateFailed'));}});
$('#diagnostics-link').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('#diagnostics-link');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if (!diagnosticPanel) {
      const { mountDiagnostics } = await import('./diagnostics/panel');
      diagnosticPanel = mountDiagnostics($('#diagnostic-panel'), { language: store.state.settings.lang, onClose: () => navigate('settings') });
    }
    navigate('diagnostics');
  } catch { toast(t('diagnosticsUnavailable')); }
  finally { button.disabled = false; }
});
for(const selector of ['#install-top','#install-settings']) $(selector).addEventListener('click',async()=>{try{toast(t(await pwa.requestInstall()?'installAccepted':'installDeclined'));}catch{toast(t('offlineUnavailable'));}});
$('#export-data').addEventListener('click',async()=>{
  try { const data=await store.exportData(); const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const href=URL.createObjectURL(blob);const a=document.createElement('a');a.href=href;a.download=`wut-launcher-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000); }
  catch {toast(t('storageProblem'));}
});
$('#import-data').addEventListener('click',()=>$<HTMLInputElement>('#import-file').click());
$('#import-file').addEventListener('change',async()=>{
  const targetStore=store;
  const input=$<HTMLInputElement>('#import-file');const file=input.files?.[0]; input.value=''; if(!file)return;
  try { if(file.size>2_000_000)throw new Error('size');const data:unknown=JSON.parse(await file.text());if(store!==targetStore)return;confirmAction(t('import'),t('importConfirm'),()=>commit(()=>store.importData(data),'imported')); }
  catch{toast(t('importInvalid'));}
});
$('#dialog-form').addEventListener('submit',event=>{event.preventDefault();const action=dialogAction;const data=new FormData($<HTMLFormElement>('#dialog-form'));$<HTMLDialogElement>('#dialog').close();if(action)void Promise.resolve(action(data)).catch(()=>toast(t('storageProblem')));});
// Opening the touch keyboard can move the input before WebKit dispatches
// click. Only a press that started on the backdrop may dismiss the dialog.
let pressedBackdrop=false;
$('#dialog').addEventListener('pointerdown', event => {
  pressedBackdrop=event.isPrimary && event.target===event.currentTarget;
},true);
$('#dialog').addEventListener('pointercancel',()=>{pressedBackdrop=false;});
$('#dialog').addEventListener('click', event => {
  const dialog = $<HTMLDialogElement>('#dialog');
  const backdrop=pressedBackdrop;
  pressedBackdrop=false;
  if (event.target !== dialog || !backdrop) return;
  const rect = dialog.getBoundingClientRect();
  if (dialog.querySelector('#new-tab-fields') || event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});
$('#dialog').addEventListener('close',()=>{if($<HTMLDialogElement>('#dialog').open)return;dialogAction=null;lastFocus?.focus({preventScroll:true});});
document.addEventListener('keydown',event=>{if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!document.querySelector('dialog[open]') && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)){event.preventDefault();navigate('home');$('#address').focus();}});
document.addEventListener('visibilitychange',()=>{applyPresentation();renderMetrics();});
for(const event of ['online','offline'])window.addEventListener(event,render);
darkQuery.addEventListener('change',applyPresentation);motionQuery.addEventListener('change',()=>{applyPresentation();renderMetrics();});
const primaryStore = store;
primaryStore.subscribe(() => { if (store === primaryStore) render(); });
pwa.subscribe(renderPwa);
void primaryStore.ready.then(()=>{if(store!==primaryStore)return;shown=store.state.settings.performance==='battery'?8:store.state.settings.performance==='performance'?48:reducedEffects()?16:24;render();});
void pwa.ready.then(renderPwa).catch(()=>renderPwa());
if (appLayout) navigate('workspace'); else render();
void restoreTabs();
if (!desktop && location.hash==='#wut-native') void openNative();
if (appLayout && location.origin === 'https://wut-scan-qr.thanawutmalirum29.workers.dev') void tabs.scanIfNew();
