// Only the sender tab has these bindings. Reconnecting replaces the transport
// while the game tab, capture tracks and browser context remain alive.
let stream
let current
let limits
let quality = { height: 720, fps: 30, bitrate: 3_000_000 }
let audible = false

window.captureTab = async ({ audio, width, height, maxFps }) => {
  stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', width, height, frameRate: { ideal: maxFps, max: maxFps } },
    audio: audio && { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  })
  const settings = stream.getVideoTracks()[0]?.getSettings()
  if (settings?.displaySurface !== 'browser' ||
      stream.getAudioTracks().length !== Number(audio)) throw new Error('Tab capture unavailable')
  limits = { height: Math.min(height, settings.height || height), fps: Math.min(maxFps, settings.frameRate || maxFps) }
  audible = audio
  for (const track of stream.getTracks()) track.onended = () => window.endSession()
}

function send(message) {
  const channel = current?.channel
  if (channel?.readyState === 'open' && channel.bufferedAmount < 16384) channel.send(JSON.stringify(message))
}
window.reportUsage = metrics => {
  if (current?.live) send({ type: 'usage', ...metrics })
}

async function applyQuality(sender, request) {
  const { height, fps, bitrate } = request
  if (![144, 240, 360, 480, 720, 1080].includes(height) || ![10, 15, 20, 30, 60].includes(fps) ||
      !Number.isSafeInteger(bitrate) || bitrate <= 0) return
  const parameters = sender.getParameters()
  const encoding = parameters.encodings[0]
  encoding.maxBitrate = Math.max(80_000, Math.min(12_000_000, bitrate))
  encoding.maxFramerate = Math.min(limits.fps, fps)
  encoding.scaleResolutionDownBy = Math.max(1, limits.height / height)
  await sender.setParameters(parameters)
  // These are encoder limits. Only the receiver can report decoded FPS/size.
  return {
    type: 'quality', height: Math.min(limits.height, height),
    fps: encoding.maxFramerate, bitrate: encoding.maxBitrate
  }
}

// Serialize input across old/new channels as well as within each channel.
// Invalidating the generation discards stale commands before releasing input.
let commands = Promise.resolve()
let queued = 0
function suspend(peer) {
  if (peer !== current || !peer.live) return
  peer.live = false
  peer.generation++
  window.suspended()
  commands = commands.then(() => window.releaseInput()).catch(() => window.endSession())
}
function ready(peer, probe = false) {
  if (peer !== current || peer.channel?.readyState !== 'open' ||
      peer.pc.connectionState !== 'connected') return
  if (peer.live && (!probe || peer.replied)) return
  // The handshake must not be dropped by the best-effort metrics buffer cap.
  // A single probe may repeat the marker, never the connection callback.
  try { peer.channel.send(JSON.stringify({ type: 'ready' })) }
  catch { return peer.channel.close() }
  if (peer.live) {
    peer.replied = true
    return
  }
  peer.replied = false
  peer.live = true
  window.connected()
}
function handle(peer, data) {
  if (peer !== current || typeof data !== 'string' || data.length > 192) return
  let command
  try { command = JSON.parse(data) } catch { return }
  if (command?.type === 'ready?') return ready(peer, true)
  if (!peer.live) return
  if (queued >= 64) return window.endSession()
  const generation = peer.generation
  const live = () => current === peer && peer.generation === generation && peer.live
  queued++
  commands = commands.then(async () => {
    if (!live()) return
    if (command?.type === 'quality') {
      try {
        const applied = await applyQuality(peer.video, command)
        if (applied && live()) {
          quality = command
          send(applied)
        }
      } catch {
        if (live()) send({ type: 'quality', unsupported: true })
      }
    } else if (command?.type === 'audio') {
      if (!peer.audio || typeof command.enabled !== 'boolean') return
      try {
        await peer.audio.replaceTrack(command.enabled ? stream.getAudioTracks()[0] : null)
        if (live()) {
          audible = command.enabled
          send({ type: 'audio', enabled: audible })
        }
      } catch {
        if (live()) send({ type: 'audio', unsupported: true })
      }
    } else if (await window.dispatchInput(command) && live()) send({ type: 'ack', id: command.id })
  }).catch(() => window.endSession()).finally(() => queued--)
}

window.publish = async ({ rtc, offer }) => {
  const pc = new RTCPeerConnection(rtc)
  const peer = { pc, generation: 0, live: false }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') ready(peer)
    if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) suspend(peer)
  }
  pc.ondatachannel = ({ channel }) => {
    if (peer.channel || channel.label !== 'controls') return channel.close()
    peer.channel = channel
    channel.onclose = () => suspend(peer)
    // Chromium may already report "open" during datachannel, before it
    // announces the opening. Wait for the channel's own open event.
    channel.onopen = () => ready(peer)
    channel.onmessage = ({ data }) => handle(peer, data)
  }
  try {
    await pc.setRemoteDescription(offer)
    for (const track of stream.getTracks()) peer[track.kind] = pc.addTrack(track, stream)
    await pc.setLocalDescription(await pc.createAnswer())
    if (!audible && peer.audio) await peer.audio.replaceTrack(null)
    await applyQuality(peer.video, quality)
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
      const timer = setTimeout(resolve, 5500)
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState !== 'complete') return
        clearTimeout(timer)
        resolve()
      }
    })
    const answer = pc.localDescription.toJSON()
    // A failed re-offer must leave any surviving peer intact. Only retire it
    // once the replacement answer exists, and continue the same grace window
    // until the new data channel opens.
    if (current) {
      suspend(current)
      current.pc.close()
    }
    current = peer
    ready(peer)
    return answer
  } catch (error) {
    pc.close()
    throw error
  }
}

// Report observed encoder data separately from requested quality and capture settings.
window.encoderStats = async () => {
  const stats = await current.video.getStats()
  const video = [...stats.values()].find(r => r.type === 'outbound-rtp' && r.kind === 'video')
  if (!video?.framesEncoded) return null
  const source = stats.get(video.mediaSourceId)
  const pair = [...stats.values()].find(r => r.type === 'candidate-pair' && r.nominated)
  return {
    captureFps: source?.framesPerSecond ?? null, encodeFps: video.framesPerSecond ?? null,
    encoder: video.encoderImplementation ?? null, powerEfficient: video.powerEfficientEncoder ?? null,
    encodeMs: Number.isFinite(video.totalEncodeTime) ? Math.round(video.totalEncodeTime * 1000 / video.framesEncoded) : null,
    bandwidthKbps: Number.isFinite(pair?.availableOutgoingBitrate) ? Math.round(pair.availableOutgoingBitrate / 1000) : null
  }
}
