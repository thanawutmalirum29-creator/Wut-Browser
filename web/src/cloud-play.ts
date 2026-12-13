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

// The 0.1.4 host serves its own WebRTC player and rejects iframe embedding.
// Keep the native link so Safari can open it directly from a user gesture.
export function bindCloudPlay(panel: HTMLElement): void {
  const input = panel.querySelector<HTMLInputElement>('#cloud-host')!;
  const link = panel.querySelector<HTMLAnchorElement>('#cloud-launch')!;
  const error = panel.querySelector<HTMLElement>('#cloud-error')!;
  const target = panel.querySelector<HTMLOutputElement>('#cloud-target')!;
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
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  link.addEventListener('click', event => {
    if (!link.hasAttribute('href') || serverOrigin(input.value) !== link.origin) {
      event.preventDefault();
      update();
      input.focus();
    }
  });
  update();
}
