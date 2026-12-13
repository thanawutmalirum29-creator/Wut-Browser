import './cloud-play.css';

// Check the raw address before URL parsing can discard dot segments, empty
// credentials or an empty query. Only navigate to a canonical HTTPS root.
function serverOrigin(value: string): string | null {
  const address = value.trim();
  if (!/^https:\/\/[^\s\p{Cc}\p{Cf}@\\/?#%]+\/?$/iu.test(address)) return null;
  try {
    const url = new URL(address);
    if (url.origin === location.origin || url.port === '0' || url.hostname === 'wut-cloud.invalid') return null;
    return url.origin;
  } catch { return null; }
}

// The host serves its own WebRTC player and rejects iframe embedding.
// Keep the native link so Safari can open it directly from a user gesture.
export function bindCloudPlay(panel: HTMLElement, initialProfile: string): (profile: string) => void {
  const input = panel.querySelector<HTMLInputElement>('#cloud-host')!;
  const link = panel.querySelector<HTMLAnchorElement>('#cloud-launch')!;
  const error = panel.querySelector<HTMLElement>('#cloud-error')!;
  const target = panel.querySelector<HTMLOutputElement>('#cloud-target')!;
  const saved = panel.querySelector<HTMLElement>('#cloud-saved')!;
  const reuse = panel.querySelector<HTMLButtonElement>('#cloud-reuse')!;
  const forget = panel.querySelector<HTMLButtonElement>('#cloud-forget')!;
  const storageError = panel.querySelector<HTMLElement>('#cloud-storage-error')!;
  const drafts = new Map<string, string>();
  const prefix = 'wut.launcher.cloud.v1.';
  let profile = initialProfile;
  let remembered = '';
  panel.querySelector<HTMLElement>('#cloud-rtc')!.hidden =
    window.isSecureContext && typeof RTCPeerConnection === 'function' &&
    typeof RTCPeerConnection.prototype.addTransceiver === 'function' &&
    typeof RTCPeerConnection.prototype.createDataChannel === 'function';

  function update(): void {
    const origin = serverOrigin(input.value);
    const invalid = !origin && input.value.trim() !== '';
    error.hidden = !invalid;
    input.setAttribute('aria-invalid', String(invalid));
    link.setAttribute('aria-disabled', String(!origin));
    if (origin) link.href = origin + '/';
    else link.removeAttribute('href');
    target.value = origin ?? '';
  }
  // Only the canonical address from a launch gesture is persisted. The
  // launcher never receives the player's authentication or session data.
  function restore(): void {
    storageError.hidden = true;
    remembered = '';
    try {
      remembered = serverOrigin(localStorage.getItem(prefix + profile) ?? '') ?? '';
    } catch { storageError.hidden = false; }
    saved.hidden = !remembered;
    reuse.textContent = remembered;
  }
  function selectProfile(next: string): void {
    const draft = serverOrigin(input.value);
    if (draft && draft !== remembered) drafts.set(profile, draft);
    else drafts.delete(profile);
    profile = next;
    restore();
    input.value = drafts.get(profile) ?? remembered;
    update();
  }
  reuse.onclick = () => {
    input.value = remembered;
    update();
    link.focus();
  };
  forget.onclick = () => {
    try { localStorage.removeItem(prefix + profile); }
    catch { storageError.hidden = false; return; }
    if (serverOrigin(input.value) === remembered) input.value = '';
    restore();
    update();
    input.focus();
  };
  window.addEventListener('storage', event => {
    if (event.key && !event.key.startsWith(prefix)) return;
    if (event.key) drafts.delete(event.key.slice(prefix.length));
    else drafts.clear();
    if (event.key && event.key !== prefix + profile) return;
    // A different tab can forget this server, but must never silently
    // redirect a pending launch to a different server.
    const previous = remembered;
    restore();
    if (previous && remembered !== previous && serverOrigin(input.value) === previous) {
      input.value = '';
      update();
    }
  });
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  link.addEventListener('click', event => {
    const origin = serverOrigin(input.value);
    if (!origin || link.href !== origin + '/') {
      event.preventDefault();
      update();
      input.focus();
      return;
    }
    try {
      localStorage.setItem(prefix + profile, origin);
      restore();
    } catch { storageError.hidden = false; }
  });
  selectProfile(initialProfile);
  return selectProfile;
}
