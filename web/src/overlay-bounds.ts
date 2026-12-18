// Use layout viewport coordinates for fixed controls. An iOS keyboard can pan
// the visual viewport as well as shrink it. Do not resize the game to match it.
const insets = document.createElement('div');
insets.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
document.body.append(insets);

export function overlayBounds(panes: Iterable<HTMLElement>, area?: DOMRect) {
  const vv = window.visualViewport, style = getComputedStyle(insets);
  const x = vv?.offsetLeft ?? 0, y = vv?.offsetTop ?? 0;
  const left = Math.max(area?.left ?? 0, x + parseFloat(style.paddingLeft));
  const top = Math.max(area?.top ?? 0, y + parseFloat(style.paddingTop));
  const right = Math.min(area?.right ?? innerWidth, x + (vv?.width ?? innerWidth) - parseFloat(style.paddingRight));
  let bottom = Math.min(area?.bottom ?? innerHeight, y + (vv?.height ?? innerHeight) - parseFloat(style.paddingBottom));
  function avoidKeyboard(doc:Document, offset = 0) {
    const deck = doc.querySelector('wut-keyboard:not([hidden])')?.getBoundingClientRect();
    if (deck?.height) bottom = Math.min(bottom, offset + deck.top);
  }
  avoidKeyboard(document);
  for (const pane of panes) {
    if (pane.hidden || pane.dataset.kind !== 'cloud') continue;
    const frame = pane.querySelector('iframe');
    if (frame?.contentDocument && frame.getClientRects().length)
      avoidKeyboard(frame.contentDocument, frame.getBoundingClientRect().top);
  }
  return { left, top, right, bottom };
}

export function watchViewport(draw:()=>void) {
  window.visualViewport?.addEventListener('resize',draw);
  window.visualViewport?.addEventListener('scroll',draw);
  window.addEventListener('resize',draw);
  window.addEventListener('wut-keyboard-height',draw);
}
