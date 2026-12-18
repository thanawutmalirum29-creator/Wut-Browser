// Each receiver owns its own worker, invisible to untrusted game frames.
;(() => {
  if (location.hostname === 'wut-cloud.invalid') return
  let sequence = 0, worker
  const pending = new Map()
  const bridge = location.protocol === 'wut:' && window.parent.wutDesktop
  let peerId, retryPeer
  window.WutDirect = async (op, value, script, progress) => {
    if (bridge?.peer) {
      if (op === 'gameScreens' || op === 'sharedApp') return bridge.peer(op, value)
      if (op === 'pair') retryPeer = undefined
      const pairing = op === 'pair' && typeof value === 'string' && value.startsWith('WUT2.')
      if (pairing || op === 'inspect' || (op === 'retry' && retryPeer) || (op === 'metrics' && value === peerId)) {
        const start = performance.now()
        const result = await bridge.peer(op === 'retry' ? 'inspect' : op, op === 'retry' ? retryPeer : value)
        if (result) {
          if (pairing) retryPeer = result.id
          const ready = result.status === 'Online'
          progress?.({stage:pairing ? 'pair' : 'discovery', state:ready ? 'PASS' : 'FAIL',
            ms:Math.round(performance.now() - start), reason:ready ? undefined : 'peer'})
          if (!ready) throw Object.assign(Error('Offline'), { reason:'peer' })
          return result
        }
        if (op !== 'inspect') throw Object.assign(Error('Offline'), { reason:'peer' })
      }
      if (op === 'list' || op === 'saved') {
        const [legacy, peers] = await Promise.allSettled([legacyDirect(op, value, script), bridge.peer(op, value)])
        if (legacy.status === 'rejected' && peers.status === 'rejected') throw legacy.reason
        return [...(legacy.value || []), ...(peers.value || [])]
      }
      if (op === 'select' || op === 'forget' || op === 'rename') {
        const result = await bridge.peer(op, value)
        if (op === 'forget' && result && retryPeer === value) retryPeer = undefined
        if (op === 'select') {
          peerId = result?.id
          if (result && result.status !== 'Online') throw Error('Offline')
        }
        if (result) return result
      }
      if (op === 'session' && peerId && peerId === value.host) {
        const response = await bridge.peer(op, value)
        if (!response?.value) throw Object.assign(Error('Unavailable'), { status: response?.status || 403,
          ...(response?.error==='recovering' ? {error:'recovering'} : {}) })
        return response.value
      }
    }
    if (!bridge?.peer && op === 'pair' && typeof value === 'string' && value.startsWith('WUT2.')) {
      const relay = typeof document !== 'undefined' && document.getElementById('peer-relay')?.value.trim()
      return legacyDirect(op, {peerCode:value,relay}, script, progress)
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
        if (data.failed) pair?.reject(Object.assign(Error('Direct host unavailable'), { status: data.status, reason: data.reason,
          ...(['recovering','single','occupied'].includes(data.error) ? {error:data.error} : {}) }))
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
