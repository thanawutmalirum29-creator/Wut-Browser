// Each receiver owns its own worker, invisible to untrusted game frames.
;(() => {
  if (location.hostname === 'wut-cloud.invalid') return
  let sequence = 0, worker
  const pending = new Map()
  const bridge = location.protocol === 'wut:' && window.parent.wutDesktop
  let peerId
  window.WutDirect = async (op, value, script, progress) => {
    if (bridge?.peer) {
      if (op === 'pair' && typeof value === 'string' && value.startsWith('WUT2.')) return bridge.peer(op, value)
      if (op === 'list' || op === 'saved') {
        const [legacy, peers] = await Promise.all([legacyDirect(op, value, script), bridge.peer(op, value)])
        return [...legacy, ...peers]
      }
      if (op === 'select' || op === 'forget' || op === 'rename') {
        const result = await bridge.peer(op, value)
        if (op === 'select') {
          peerId = result?.id
          if (result && result.status !== 'Online') throw Error('Offline')
        }
        if (result) return result
      }
      if (op === 'session' && peerId && peerId === value.host) {
        const response = await bridge.peer(op, value)
        if (!response?.value) throw Object.assign(Error('Unavailable'), { status: response?.status || 403 })
        return response.value
      }
    }
    return legacyDirect(op, value, script, progress)
  }
  const legacyDirect = (op, value, script = 'direct-worker.js', progress) => new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(script)
      worker.onmessage = ({ data }) => {
        const pair = pending.get(data.id)
        if (data.step) { pair?.progress?.(data.step); return }
        pending.delete(data.id)
        if (data.failed) pair?.reject(Object.assign(Error('Direct host unavailable'), { status: data.status, reason: data.reason }))
        else pair?.resolve(data.result)
      }
      worker.onerror = () => {
        for (const pair of pending.values()) pair.reject(Object.assign(Error('Direct host unavailable'), { reason: 'worker' }))
        pending.clear()
        worker.terminate()
        worker = null
      }
    }
    const id = ++sequence
    pending.set(id, { resolve, reject, progress })
    worker.postMessage({ id, op, value, trace: !!progress })
  })
})()
