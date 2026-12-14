// Each receiver owns its own worker, invisible to untrusted game frames.
;(() => {
  if (location.hostname === 'wut-cloud.invalid') return
  let sequence = 0, worker
  const pending = new Map()
  window.WutDirect = (op, value, script = 'direct-worker.js') => new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(script)
      worker.onmessage = ({ data }) => {
        const pair = pending.get(data.id)
        pending.delete(data.id)
        if (data.failed) pair?.reject(Object.assign(Error('Direct host unavailable'), { status: data.status, reason: data.reason }))
        else pair?.resolve(data.result)
      }
      worker.onerror = () => {
        for (const pair of pending.values()) pair.reject(Error('Direct host unavailable'))
        pending.clear()
        worker.terminate()
        worker = null
      }
    }
    const id = ++sequence
    pending.set(id, { resolve, reject })
    worker.postMessage({ id, op, value })
  })
})()
