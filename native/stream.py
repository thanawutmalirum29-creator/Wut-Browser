"""One live grant per private display, independent of the game's lifecycle."""

import asyncio
import time
import uuid
from fractions import Fraction

import av
from aiortc import (
    RTCConfiguration,
    RTCPeerConnection,
    RTCRtpSender,
    RTCSessionDescription,
    VideoStreamTrack,
)

from runtime import HEIGHTS, RATES

# Android letter/digit, navigation, punctuation, modifiers, gamepad and function keys.
KEYS = {
    *range(7, 17),
    *range(19, 24),
    *range(29, 63),
    *range(66, 78),
    *range(96, 111),
    *range(111, 116),
    *range(122, 125),
    *range(131, 143),
}


def number(value, low, high):
    if type(value) not in (float, int) or not low <= value <= high:
        raise ValueError
    return value


def event(msg):
    kind = msg["kind"]
    if (
        kind == "key"
        and type(msg["code"]) is int
        and msg["code"] in KEYS
        and type(msg["pressed"]) is bool
    ):
        return dict(
            kind=kind,
            code=msg["code"],
            pressed=msg["pressed"],
            meta=int(number(msg.get("meta", 0), 0, 8191)),
        )
    if kind == "pad" and isinstance(msg["axes"], list) and len(msg["axes"]) == 4:
        return dict(kind=kind, axes=[number(x, -1, 1) for x in msg["axes"]])
    if kind not in ("down", "move", "up", "wheel"):
        raise ValueError
    xy = dict(kind=kind, x=number(msg["x"], 0, 1), y=number(msg["y"], 0, 1))
    if kind == "wheel":
        return dict(**xy, delta=number(msg["delta"], -8, 8))
    if kind in ("down", "up", "move") and type(msg["pointer"]) is int:
        return dict(
            **xy, pointer=number(msg["pointer"], 0, 9), mouse=msg.get("mouse") is True
        )
    raise ValueError


class Track(VideoStreamTrack):
    def __init__(self, stream):
        super().__init__()
        self.stream = stream
        self.decoder = av.CodecContext.create("mjpeg", "r")
        self.started = time.monotonic()

    async def recv(self):
        while True:
            meta, data = await self.stream.queue.get()
            if not self.stream.authorized():
                continue
            packet = av.Packet(data)
            if meta["format"] == "h264":
                video = packet
            else:
                video = (await asyncio.to_thread(self.decoder.decode, packet))[0]
            # Decoder work yields the loop. Recheck after a concurrent pause,
            # revocation or display loss before handing a frame to WebRTC.
            if not self.stream.authorized() or not self.stream.fresh():
                continue
            video.pts = int((time.monotonic() - self.started) * 90000)
            video.time_base = Fraction(1, 90000)
            return video


class Stream:
    def __init__(self, peer, key, instance, token):
        self.peer, self.key, self.instance = peer, key, instance
        self.token = str(uuid.UUID(token))
        self.queue = asyncio.Queue(2)
        self.last = 0
        self.settings = None
        self.pc = self.sender = self.negotiation = None
        self.sync = False
        self.height, self.fps = 480, 15
        self.hardware_failed = False

    def authorized(self):
        return self.instance.viewer is self and self.peer.allowed(self.instance.slot.id)

    def fresh(self):
        return (
            self.instance.visible and self.last > 0 and time.monotonic() - self.last < 5
        )

    def quality(self, msg):
        if msg["height"] not in HEIGHTS or msg["fps"] not in RATES:
            raise ValueError
        self.height, self.fps = int(msg["height"]), int(msg["fps"])
        self.adjust()

    def adjust(self):
        inst = self.instance
        if not self.authorized() or not inst.visible or not self.sender:
            return
        primary = self.peer.focus == self.key
        height, fps = self.height, self.fps
        if not primary and self.peer.focus:
            height, fps = min(height, 360), min(fps, 10)
        limit = self.peer.manager.admission.limits.get(inst.slot.host)
        if limit:
            height, fps = limit.quality(height, fps, inst.metrics)
        if inst.metrics.get("pressure"):
            height, fps = min(height, 360), min(fps, 5)
        hardware = (
            self.pc is not None
            and not self.hardware_failed
            and inst.limit > 0
            and height >= inst.slot.height
            and self.peer.manager.encoder_available(inst)
        )
        if not hardware:
            fps = min(fps, 15 if self.pc else 5)
        settings = (height, fps, hardware)
        if self.settings != settings:
            self.settings = settings
            self.sync = False
            inst.write("video", height=height, fps=fps, hardware=hardware)

    def blank(self):
        self.last = 0
        self.settings = None
        self.sync = False
        while not self.queue.empty():
            self.queue.get_nowait()
        if self.peer.focus == self.key:
            self.peer.select(None)

    def frame(self, meta, data):
        if not self.authorized() or not self.sender:
            return
        if meta["format"] == "jpeg" and self.settings and self.settings[2]:
            # Codec allocation or encoding failed on this Android. Stay on
            # software for this subscription and free its reservation.
            self.hardware_failed = True
            self.adjust()
        if self.queue.full():
            while not self.queue.empty():
                self.queue.get_nowait()
            self.sync = False
        if meta["format"] == "h264":
            if not self.pc or not (self.sync or meta.get("sync")):
                return
            self.sync = True
        self.last = time.monotonic()
        self.queue.put_nowait((meta, data))

    async def snapshots(self):
        # An opaque subscription UUID prevents late frames painting a replacement pane.
        prefix = self.token.encode("ascii")
        while True:
            meta, data = await self.queue.get()
            if self.authorized() and meta["format"] == "jpeg":
                await self.peer.ws.send_bytes(prefix + data)

    async def begin(self, offer):
        if offer:
            self.pc = pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
            transceiver = pc.addTransceiver("video", direction="sendonly")
            transceiver.setCodecPreferences(
                [
                    c
                    for c in RTCRtpSender.getCapabilities("video").codecs
                    if c.mimeType == "video/H264"
                ]
            )
            await pc.setRemoteDescription(
                RTCSessionDescription(sdp=offer, type="offer")
            )
            if (
                len(pc.getTransceivers()) != 1
                or pc.getTransceivers()[0].kind != "video"
            ):
                raise ValueError
            transceiver.sender.replaceTrack(Track(self))
            await pc.setLocalDescription(await pc.createAnswer())
            if not self.authorized():
                raise PermissionError
            await self.peer.ws.send_json(
                dict(op="answer", token=self.token, sdp=pc.localDescription.sdp)
            )
            self.sender = True
        else:
            self.sender = asyncio.create_task(self.snapshots())
        self.adjust()

    async def close(self):
        if self.instance.viewer is self:
            if self.instance.status == "disconnected":
                self.peer.lost(self)
            self.instance.viewer = None
            self.peer.streams.pop(self.key, None)
            self.instance.write("pause")
            self.instance.encoder = None
            self.blank()
        if self.negotiation and self.negotiation is not asyncio.current_task():
            self.negotiation.cancel()
            await asyncio.gather(self.negotiation, return_exceptions=True)
        if self.pc:
            await self.pc.close()
        elif self.sender:
            self.sender.cancel()
            await asyncio.gather(self.sender, return_exceptions=True)
