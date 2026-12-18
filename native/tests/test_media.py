import asyncio
import unittest
from unittest.mock import Mock

from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from mock_broker import jpeg
from test_runtime import Socket, target

from stream import Stream


class Media(unittest.IsolatedAsyncioTestCase):
    async def test_lan_video_without_stun(self):
        receiver = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        self.addAsyncCleanup(receiver.close)
        receiver.addTransceiver("video", direction="recvonly")
        await receiver.setLocalDescription(await receiver.createOffer())
        peer, instance = Mock(), Mock()
        peer.ws = Socket()
        peer.manager.admission.limits = {}
        instance.slot, instance.limit = target(1), 0
        instance.metrics = {}
        instance.visible = True
        stream = Stream(peer, "one", instance, instance.slot.id)
        self.addAsyncCleanup(stream.close)
        instance.viewer = stream
        await stream.begin(receiver.localDescription.sdp)
        sdp = peer.ws.messages[0]["sdp"]
        self.assertNotIn("VP8", sdp)
        await receiver.setRemoteDescription(
            RTCSessionDescription(sdp=sdp, type="answer")
        )
        track = receiver.getReceivers()[0].track
        picture = jpeg(240)

        async def produce():
            while True:
                stream.frame({"format": "jpeg"}, picture)
                await asyncio.sleep(0.1)

        sender = asyncio.create_task(produce())
        try:
            frame = await asyncio.wait_for(track.recv(), 15)
            self.assertEqual((frame.width, frame.height), (120, 240))
        finally:
            sender.cancel()
