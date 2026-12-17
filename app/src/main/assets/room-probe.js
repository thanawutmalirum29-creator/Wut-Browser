// A read-only, one-shot probe. No installed listeners, page mutations, cookies or network requests.
// Return only normalized geometry and a known control kind. Native code checks the target again.
(function (command, cloud, x, y) {
  'use strict'
  function game(value) {
    try {
      const u = new URL(value)
      return !u.username && !u.password &&
        (u.origin === 'https://www.wolvesville.com' || u.origin === 'https://wolvesville.com')
    } catch { return false }
  }
  if (window !== window.top || document.hidden || !['INVITE', 'START', 'CONTINUE', 'REPLAY'].includes(command)) return null
  if (cloud) {
    if (location.origin !== 'https://wut-cloud.invalid' || location.pathname !== '/receiver/unified.html') return null
    const info = window.wutTab?.info()
    if (!game(info?.url) || info.status !== 'Online' || !window.wutTab?.roomReady?.() ||
        !document.querySelector('#details')?.hidden) return null
  } else if (!game(location.href)) return null
  const vp = window.visualViewport
  const w = vp?.width || innerWidth, h = vp?.height || innerHeight
  if (!w || !h || (vp && (vp.offsetLeft || vp.offsetTop || Math.abs(vp.scale - 1) > .01))) return null
  const shown = el => {
    const r = el.getBoundingClientRect()
    if (r.width < 3 || r.height < 3 || r.right <= 0 || r.bottom <= 0 || r.left >= w || r.top >= h) return false
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (node.hidden || node.inert || style.visibility !== 'visible' || Number(style.opacity) < .72) return false
    }
    return true
  }
  const visible = selector => Array.from(document.querySelectorAll(selector)).filter(shown)
  // Verification always belongs to the person using the enlarged pane.
  if (visible('iframe,object,embed,.cf-turnstile,#challenge-form,#cf-challenge-running').length) return null
  let imageButton = false
  if (!cloud) {
    const label = el => (el.innerText?.trim() || el.getAttribute('aria-label')?.trim() || el.alt || el.value || '').trim()
    const buttons = 'button,[role="button"],input[type="button"],a[href],[role="menuitem"],flt-semantics'
    const controls = visible(buttons + ',[tabindex="0"],[onclick]')
      .filter(el => el.matches(buttons) || el.hasAttribute('onclick') || getComputedStyle(el).cursor === 'pointer')
    const disabled = ':disabled,[disabled],[aria-disabled="true"],[inert]'
    const candidate = (element, kind) => {
      if (element.closest(disabled)) return null
      const r = element.getBoundingClientRect()
      const u = r.left + r.width / 2, v = r.top + r.height / 2
      if (u <= 0 || v <= 0 || u >= w || v >= h || !element.contains(document.elementFromPoint(u,v))) return null
      return [kind, u / w, v / h]
    }
    const dialogs = visible('dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]')
    const joins = controls.filter(el => label(el) === 'เข้าร่วม')
    const result = command === 'CONTINUE' || command === 'REPLAY'
    if (result && !joins.length && dialogs.length <= 1) {
      const text = command === 'CONTINUE' ? 'ดำเนินการต่อ' : 'เล่นกับเพื่อนอีกครั้ง'
      const matches = controls.filter(el => label(el) === text && (!dialogs.length || dialogs[0].contains(el)))
      if (matches.length) return matches.length === 1 ? candidate(matches[0], command) : null
    }
    if (dialogs.length || joins.length) {
      if (command !== 'INVITE' || joins.length !== 1 || dialogs.length > 1) return null
      let box = dialogs[0] || joins[0].parentElement
      while (box && box !== document.body && box.contains(joins[0])) {
        if ((box.innerText || '').split(/\r?\n/).some(line => line.trim() === 'คำเชิญใหม่') &&
            controls.some(el => box.contains(el) && label(el) === 'ยกเลิก')) return candidate(joins[0], 'JOIN')
        if (dialogs.length) break
        box = box.parentElement
      }
      return null
    }
    if (command === 'START') {
      const starts = controls.filter(el => label(el) === 'เริ่มเกม')
      if (starts.length) {
        // The invitation setting changes text when toggled. It only identifies
        // the waiting room and must never become the Start target.
        const room = controls.some(el => /^(?:เชิญ|(?:ปิด|เปิด)การเชิญจากทุกคน)$/.test(label(el).replace(/[\s\u200b]+/g,'')))
        return room && starts.length === 1 ? candidate(starts[0], 'START') : null
      }
    } else if (command === 'INVITE') {
      const names = ['คำเชิญใหม่','คำเชิญเล่นเกม','รับคำเชิญ','Game invitation','New invitation']
      const letters = controls.filter(el => {
        if (names.includes(label(el))) return true
        // An icon can have visible text of its own. A plain inbox icon alone is ambiguous.
        if (/^✉[\uFE0E\uFE0F]?$/.test(label(el)) && names.includes(el.getAttribute('aria-label')?.trim())) return true
        const img = el.querySelector('img,[role="img"]')
        if (!img || !shown(img) || label(el)) return false
        return names.includes(label(img)) ||
          /(?:wolf[-_]?invitation|invite[-_]?envelope|game[-_]?invite)/i.test(img.getAttribute('src')?.split('?')[0] || '')
      })
      if (letters.length) return letters.length === 1 ? candidate(letters[0], 'ENVELOPE') : null
      // A web-rendered icon can have no accessible name and an opaque asset URL.
      // Request pixels only. Both the first and the repeated native match must
      // land on a visible, enabled graphic, even if the image ignores pointer events.
      imageButton = controls.some(el => {
        if (label(el) || el.closest(disabled + ',a[href]')) return false
        const graphic = 'img,[role="img"],svg,[style*="background-image"]'
        const img = el.matches(graphic) ? el : el.querySelector(graphic)
        if (!img || !shown(img) || label(img)) return false
        const r = img.getBoundingClientRect()
        const u = x == null ? r.left + r.width/2 : x*w
        const v = y == null ? r.top + r.height/2 : y*h
        const at = document.elementFromPoint(u,v)
        return u >= r.left && u < r.right && v >= r.top && v < r.bottom &&
          el.contains(at) && (img.contains(at) || at.contains(img))
      })
    }
  }
  const surfaces = visible(cloud ? 'main > video,main > canvas#snapshot' : 'canvas,flutter-view,flt-glass-pane')
    .filter(el => {
      const r = el.getBoundingClientRect()
      return r.width >= .5*w && r.height >= .46*h
    })
  if (!surfaces.length && imageButton) return ['FRAME',0,0,1,1,'ENVELOPE']
  const surface = surfaces.find(el => !surfaces.some(parent => parent !== el && parent.contains(el)))
  if (!surface || surfaces.some(el => !surface.contains(el))) return null
  const r = surface.getBoundingClientRect()
  let width = r.width, height = r.height
  if (cloud) {
    const ratio = surface.tagName === 'VIDEO' ? surface.videoWidth / surface.videoHeight : surface.width / surface.height
    if (!Number.isFinite(ratio) || ratio <= 0) return null
    width = Math.min(r.width, r.height * ratio)
    height = width / ratio
  }
  const left = r.left + (r.width-width)/2, top = r.top + (r.height-height)/2
  if (left < -1 || top < -1 || left + width > w+1 || top + height > h+1) return null
  const at = document.elementFromPoint((x ?? .5)*w, (y ?? .5)*h)
  if (cloud ? at !== document.querySelector('main') && at !== surface : !surface.contains(at)) return null
  return ['FRAME', Math.max(0,left/w), Math.max(0,top/h), Math.min(1,width/w), Math.min(1,height/h)]
})
