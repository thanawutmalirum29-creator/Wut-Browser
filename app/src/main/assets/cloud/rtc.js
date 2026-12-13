'use strict'

// Listen before applying the answer. SCTP opening alone does not mean the
// remote publisher has accepted the controls channel for this game.
async function attachPeer(s, answer, { timeout, legacy = false, waitForFrame = false }) {
  const { pc, channel, video } = s
  const listeners = new AbortController()
  const { signal } = listeners
  const current = () => s.pc === pc && s.channel === channel && !s.ended
  let timer, probe, cancel
  try {
    await new Promise((resolve, reject) => {
      let applied = false
      let confirmed = legacy
      cancel = s.cancel = () => reject(new Error('closed'))
      const fail = () => reject(new Error('transport'))
      timer = setTimeout(fail, timeout)
      function check() {
        if (!current()) return cancel()
        if (['failed', 'closed'].includes(pc.connectionState) ||
            ['closing', 'closed'].includes(channel.readyState)) return fail()
        if (channel.readyState !== 'open') return
        if (!confirmed) {
          // Ask once on the same channel. Never retry a game start or input.
          if (probe == null) probe = setTimeout(() => {
            if (!current() || confirmed || channel.readyState !== 'open') return
            try { channel.send(JSON.stringify({ type: 'ready?' })) } catch { fail() }
          }, 750)
        } else if (applied && (!waitForFrame || video.videoWidth)) resolve()
      }
      channel.addEventListener('message', ({ data }) => {
        if (!current() || channel.readyState !== 'open' || typeof data !== 'string' || data.length > 2048) return
        try {
          if (JSON.parse(data)?.type !== 'ready') return
        } catch { return }
        confirmed = true
        check()
      }, { signal })
      channel.addEventListener('open', check, { signal })
      channel.addEventListener('close', check, { signal })
      pc.addEventListener('connectionstatechange', check, { signal })
      if (waitForFrame) {
        video.addEventListener('loadeddata', check, { signal })
        video.addEventListener('resize', check, { signal })
      }
      pc.setRemoteDescription(answer).then(() => {
        if (signal.aborted) return
        applied = true
        if (current() && video) video.play().catch(() => {})
        check()
      }, reject)
    })
  } finally {
    clearTimeout(timer)
    clearTimeout(probe)
    listeners.abort()
    if (s.cancel === cancel) s.cancel = null
  }
}
