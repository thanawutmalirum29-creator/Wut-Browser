// Compare the actual JPEG pixels in a private Chromium world, separate from
// site scripts. Keep one reference per live document. No DOM or storage writes.
// Sending a lossless crop avoids cumulative loss from recompressing patches.
async function compare(data, hash, known, tiles) {
  if (!data) { delete globalThis.reference; return null }
  const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0))
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
  const { width: fullWidth, height: fullHeight } = bitmap
  const canvas = new OffscreenCanvas(fullWidth, fullHeight)
  const ctx = canvas.getContext('2d', { alpha:false, willReadFrequently:true })
  try { ctx.drawImage(bitmap, 0, 0) } finally { bitmap.close() }
  const pixels = new Uint32Array(ctx.getImageData(0, 0, fullWidth, fullHeight).data.buffer)
  const base = globalThis.reference
  globalThis.reference = { hash, pixels, fullWidth, fullHeight }
  if (!known || base?.hash !== known || base.fullWidth !== fullWidth || base.fullHeight !== fullHeight) return null
  // Bound sparse updates to a 4 by 2 grid. Comparing interior pixels
  // matters here: two distant changes on one row may span a whole screen.
  const area = box => (box.right - box.x + 1) * (box.bottom - box.y + 1)
  const boxes = []
  const columns = tiles ? 4 : 1, rows = tiles ? 2 : 1
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const begin = Math.floor(i * fullWidth / columns), end = Math.floor((i + 1) * fullWidth / columns)
      const bottom = Math.floor((j + 1) * fullHeight / rows)
      const box = { x:end, y:bottom, right:-1, bottom:-1 }
      for (let row = Math.floor(j * fullHeight / rows); row < bottom; row++) {
        const start = row * fullWidth
        let left = begin
        while (left < end && base.pixels[start+left] === pixels[start+left]) left++
        if (left === end) continue
        let last = end-1
        while (last > left && base.pixels[start+last] === pixels[start+last]) last--
        box.x = Math.min(box.x, left)
        box.right = Math.max(box.right, last)
        box.y = Math.min(box.y, row)
        box.bottom = row
      }
      if (box.right >= 0) boxes.push(box)
    }
  }
  if (!boxes.length) return null
  const changed = boxes.reduce((sum,box) => sum + area(box), 0)
  if (changed > fullWidth * fullHeight / 2) return null
  const union = boxes.reduce((a,b) => ({
    x: Math.min(a.x,b.x), y: Math.min(a.y,b.y),
    right: Math.max(a.right,b.right), bottom: Math.max(a.bottom,b.bottom)
  }))
  // Do not multiply PNG headers for a small edit across a grid boundary.
  const parts = area(union) <= changed * 1.5 ? [union] : boxes
  const updates = []
  let remaining = data.length - 64
  for (const { x, y, right, bottom } of parts) {
    const width = right-x+1, height = bottom-y+1
    const patch = { base:known, x, y, width, height, fullWidth, fullHeight }
    const crop = new OffscreenCanvas(width, height)
    crop.getContext('2d', { alpha:false }).drawImage(canvas, -x, -y)
    const blob = await crop.convertToBlob({ type:'image/png' })
    remaining -= 4 * Math.ceil(blob.size / 3) + JSON.stringify({ patch, data:'' }).length + 1
    if (remaining <= 0) return null
    const reader = new FileReader()
    const encoded = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
    updates.push({ data:encoded, patch })
  }
  return updates.length === 1 ? updates[0] : { data:null, tiles:updates }
}

export function regionEncoder(cdp) {
  let world
  cdp.on('Page.frameNavigated', ({ frame }) => { if (!frame.parentId) world = undefined })
  return async (task, frame) => {
    if (task.probe || frame.hash === task.known) return { data:null }
    const full = { data:frame.data }
    if (!world && task.region !== true) return full
    try {
      if (!world) {
        const { frameTree } = await cdp.send('Page.getFrameTree')
        world = (await cdp.send('Page.createIsolatedWorld', { frameId:frameTree.frame.id })).executionContextId
      }
      const start = performance.now()
      const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
        executionContextId:world, functionDeclaration:compare.toString(),
        arguments:(task.region === true ? [frame.data, frame.hash, task.known, task.tiles === true] : [null]).map(value => ({ value })),
        awaitPromise:true, returnByValue:true
      })
      if (exceptionDetails) return full
      const encoded = result.value ?? full
      return { ...encoded, encodeMs: Math.round(performance.now() - start) }
    } catch {
      // A document change invalidates both the isolated world and its base.
      world = undefined
      return full
    }
  }
}
