// Keep Wut's own shell at its layout size. External sites and the OS retain
// their own accessibility settings.
window.addEventListener('wheel', event => {
  if (event.ctrlKey || event.metaKey) event.preventDefault();
}, { passive: false, capture: true });
window.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '0'].includes(event.key)) event.preventDefault();
}, true);
for (const type of ['gesturestart','gesturechange']) {
  window.addEventListener(type, event => event.preventDefault(), { passive: false });
}
