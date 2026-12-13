// This page never navigates to a game. The server creates a fresh pair of
// tabs and selects the one marked with the session's random capture title.
window.captureTab = async audio => {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', width: 1280, height: 720, frameRate: { max: 30 } },
    audio: audio && { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  })
  if (stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser' ||
      stream.getAudioTracks().length !== Number(audio)) throw new Error('Tab capture unavailable')
  window.gameStream = stream
  for (const track of stream.getTracks()) track.onended = () => window.endSession()
}

window.publish = async ({ rtc, offer }) => {
  const pc = new RTCPeerConnection(rtc)
  let channel
  let disconnect
  function send(message) {
    if (channel?.readyState === 'open' && channel.bufferedAmount < 16384) {
      channel.send(JSON.stringify(message))
    }
  }
  window.reportUsage = metrics => send({ type: 'usage', ...metrics })
  pc.onconnectionstatechange = () => {
    clearTimeout(disconnect)
    if (pc.connectionState === 'disconnected') disconnect = setTimeout(window.endSession, 10_000)
    if (['failed', 'closed'].includes(pc.connectionState)) window.endSession()
  }
  pc.ondatachannel = event => {
    if (channel || event.channel.label !== 'controls') return event.channel.close()
    channel = event.channel
    channel.onclose = () => window.endSession()
    const ready = () => {
      window.connected()
      send({ type: 'ready' })
    }
    if (channel.readyState === 'open') ready()
    else channel.onopen = ready
    let queued = 0
    let commands = Promise.resolve()
    channel.onmessage = ({ data }) => {
      if (typeof data !== 'string' || data.length > 192) return
      if (queued >= 64) return window.endSession()
      let command
      try { command = JSON.parse(data) } catch { return }
      queued++
      commands = commands.then(async () => {
        if (await window.dispatchInput(command)) send({ type: 'ack', id: command.id })
      }).catch(() => window.endSession()).finally(() => queued--)
    }
  }
  await pc.setRemoteDescription(offer)
  for (const track of window.gameStream.getTracks()) pc.addTrack(track, window.gameStream)
  await pc.setLocalDescription(await pc.createAnswer())
  const sender = pc.getSenders().find(s => s.track?.kind === 'video')
  if (sender) {
    const parameters = sender.getParameters()
    parameters.encodings[0].maxBitrate = 3_000_000
    parameters.encodings[0].maxFramerate = 30
    await sender.setParameters(parameters)
  }
  if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
    pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
    setTimeout(resolve, 5500)
  })
  return pc.localDescription.toJSON()
}
