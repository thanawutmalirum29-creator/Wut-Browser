// Passive test observation only. This does not replace Page Visibility APIs,
// dispatch events, change game state, or request background execution rights.
export function installRuntimeVisibilityWitness() {
  const witness = { active: false, startedAtMs: null, startedVisible: null, finishedAtMs: null,
    finishedVisible: null, events: [], overflow: false, ignoredUntrustedEvents: 0 };
  Object.defineProperty(globalThis, '__wutRuntimeVisibilityWitness', { value: witness });
  document.addEventListener('visibilitychange', event => {
    if (!witness.active) return;
    if (!event.isTrusted) { witness.ignoredUntrustedEvents++; return; }
    if (witness.events.length >= 64) { witness.overflow = true; return; }
    witness.events.push({ atMs: performance.now(), visible: !document.hidden,
      visibilityState: document.visibilityState, isTrusted: event.isTrusted });
  });
}
