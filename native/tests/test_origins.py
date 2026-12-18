import unittest
from aiohttp import ClientSession, WSServerHandshakeError, web

from host import Manager, application
from origins import peer_origin, receiver_policy, trusted
from runtime import ROOT, Catalog


class TrustedOrigins(unittest.IsolatedAsyncioTestCase):
    def test_no_credentials_wildcards_paths_or_insecure_lan(self):
        for value in [
            "https://other.lan:8443", "https://192.168.5.8", "http://127.0.0.1:18434"
        ]:
            self.assertEqual(peer_origin(value), value)
        for value in [
            "http://localhost", "http://other.lan", "https://x.lan/", "https://*.lan",
            "https://x.lan:0", "https://x.lan:99999", "ws://x.lan", "https://user@x",
            "https://x#key", "https://x?a", "https://a;script-src", "https://x\ny",
            "https://127.1", "https://x:443", "https://x.lan:", "https://x.lan.",
        ]:
            with self.assertRaises(ValueError, msg=value):
                peer_origin(value)
        for peer in ("https://a", "http://127.0.0.1"):
            with self.assertRaises(ValueError):
                trusted("https://a", [peer])
        csp = "default-src 'self'; connect-src 'self'; script-src 'self'"
        self.assertEqual(receiver_policy(csp, []), csp)
        self.assertEqual(receiver_policy(csp, ["https://host-b:9000"]),
                         csp.replace("connect-src 'self';", "connect-src 'self' wss://host-b:9000/native;"))

    async def test_secondary_accepts_only_explicit_websocket_origin(self):
        catalog = Catalog(":memory:")
        self.addCleanup(catalog.db.close)
        site = application(Manager(catalog, None), "https://b.lan", ROOT.parent / "web/dist",
                           receivers=["https://a.lan"])
        runner = web.AppRunner(site)
        await runner.setup()
        self.addAsyncCleanup(runner.cleanup)
        server = web.TCPSite(runner, "127.0.0.1", 0)
        await server.start()
        url = f"http://127.0.0.1:{runner.addresses[0][1]}/native"
        async with ClientSession() as client:
            for origin in ("https://a.lan.example", "null", "http://a.lan", "https://a.lan:9"):
                with self.assertRaises(WSServerHandshakeError) as error:
                    await client.ws_connect(url, origin=origin, headers={"Host": "b.lan"})
                self.assertEqual(error.exception.status, 403)
            for origin in ("https://a.lan", "https://b.lan"):
                async with client.ws_connect(url, origin=origin, headers={"Host": "b.lan"}) as ws:
                    self.assertEqual((await ws.receive_json())["op"], "challenge")
                    await ws.send_json({})
                    await ws.receive()
                    self.assertEqual(ws.close_code, 4003)
