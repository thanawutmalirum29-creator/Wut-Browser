// A screenshot can remain pending in Chromium after its document navigates.
// Its CDP session must be disposable without detaching input or screencast.
export function captureLifetime(attach) {
  let current, retiring, stopped = false
  let rejectClosed
  const closed = new Promise((_, reject) => { rejectClosed = reject })
  void closed.catch(() => {})
  const interrupted = () => new Error(stopped ? 'gone' : 'recovering')

  function retire(slot) {
    if (slot.retired) return
    slot.retired = true
    slot.reject(interrupted())
    if (current === slot) current = undefined
    // At most one retired session/attachment exists. Navigation does not
    // await cleanup; a subsequent frame waits within Tab's existing 18 s
    // operation bound before it may allocate a replacement session.
    const cleanup = slot.open.then(async session => {
      // A failed detach is not proof that the session was released. Keep its
      // lease until actual close; never accumulate replacements behind it.
      await Promise.race([Promise.resolve().then(() => session.detach()).catch(() => slot.closed), slot.closed])
      session.off('close', slot.onClose)
    }, () => {})
    retiring = cleanup
    void cleanup.finally(() => { if (retiring === cleanup) retiring = undefined })
  }

  function create() {
    const slot = { data: {}, retired: false }
    slot.cancelled = new Promise((_, reject) => { slot.reject = reject })
    // An idle session may be invalidated with no run awaiting cancellation.
    void slot.cancelled.catch(() => {})
    slot.open = Promise.resolve().then(attach).then(session => {
      slot.closed = new Promise(resolve => {
        slot.onClose = () => resolve()
        session.once('close', slot.onClose)
      })
      return session
    })
    current = slot
    return slot
  }

  return {
    async run(operation) {
      if (stopped) throw interrupted()
      while (retiring) await Promise.race([retiring, closed])
      if (stopped) throw interrupted()
      const slot = current ?? create()
      const check = () => { if (stopped || slot.retired || current !== slot) throw interrupted() }
      const work = (async () => {
        const session = await slot.open
        check()
        const cdp = { async send(...args) {
          check()
          const result = await session.send(...args)
          check()
          return result
        } }
        const result = await operation(cdp, slot.data)
        check()
        return result
      })()
      try { return await Promise.race([work, slot.cancelled]) }
      catch (error) { retire(slot); throw error }
    },
    invalidate() { if (current) retire(current) },
    close() {
      stopped = true
      rejectClosed(interrupted())
      if (current) retire(current)
      // Context shutdown also releases a stuck attachment/detach. Do not
      // put that shutdown behind the very operation it needs to interrupt.
    }
  }
}
