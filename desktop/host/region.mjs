// Compare the actual JPEG pixels in a private Chromium world, separate from
// site scripts. Keep one reference per live document. No DOM or storage writes.
// Sending a lossless crop avoids cumulative loss from recompressing patches.
async function compare(data, hash, known) {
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
  let x = fullWidth, y = fullHeight, right = -1, bottom = -1
  for (let row = 0; row < fullHeight; row++) {
    const start = row * fullWidth
    let left = 0
    while (left < fullWidth && base.pixels[start+left] === pixels[start+left]) left++
    if (left === fullWidth) continue
    let last = fullWidth-1
    while (last > left && base.pixels[start+last] === pixels[start+last]) last--
    x = Math.min(x, left)
    right = Math.max(right, last)
    y = Math.min(y, row)
    bottom = row
  }
  const width = right-x+1, height = bottom-y+1
  // Large changes rarely beat JPEG. Skip PNG compression in that case.
  if (width <= 0 || width * height > fullWidth * fullHeight / 2) return null
  const patch = { base:known, x, y, width, height, fullWidth, fullHeight }
  const crop = new OffscreenCanvas(width, height)
  crop.getContext('2d', { alpha:false }).drawImage(canvas, -x, -y)
  const blob = await crop.convertToBlob({ type:'image/png' })
  if (4 * Math.ceil(blob.size / 3) + JSON.stringify({ patch }).length + 32 >= data.length) return null
  const reader = new FileReader()
  const encoded = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
  return { data:encoded, patch }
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
        arguments:(task.region === true ? [frame.data, frame.hash, task.known] : [null]).map(value => ({ value })),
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
