"""Two HTTPS/WSS endpoints with independent keys on a private Linux loopback."""

import asyncio
import ipaddress
import secrets
import socket
import ssl
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from aiohttp import ClientSession, WSMsgType, WSServerHandshakeError, web
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from host import Manager, application
from runtime import Catalog
from test_runtime import sign, target


def tls_for(address, client):
    key = ec.generate_private_key(ec.SECP256R1())
    now = datetime.now(timezone.utc)
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, address)])
    cert = (
        x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
        .public_key(key.public_key()).serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1)).not_valid_after(now + timedelta(minutes=5))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(address))]), False)
        .sign(key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM)
    )
    server = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory() as tmp:
        pem = Path(tmp) / "fixture.pem"
        pem.write_bytes(cert + key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        ))
        server.load_cert_chain(pem)
    # Trust only the two ephemeral leaf certificates in this test client.
    client.load_verify_locations(cadata=cert.decode())
    return server


@unittest.skipUnless(sys.platform.startswith("linux"), "Requires two Linux loopback addresses")
class TLSBrokers(unittest.IsolatedAsyncioTestCase):
    async def test_https_discovery_wss_pairing_and_independent_revocation(self):
        client = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        endpoints = []
        for address in ("127.0.0.1", "127.0.0.2"):
            sock = socket.socket()
            self.addCleanup(sock.close)
            sock.bind((address, 0))
            endpoints.append((f"https://{address}:{sock.getsockname()[1]}", sock))
        (home, _), (peer, _) = endpoints
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp).resolve()
            (dist / "index.html").write_text("<title>Receiver fixture</title>")
            (dist / "_headers").write_text("/*\n  Content-Security-Policy: connect-src 'self';\n")
            catalogs, codes, keys = [], [], []
            for i, (origin, sock) in enumerate(endpoints):
                catalog = Catalog(":memory:")
                self.addCleanup(catalog.db.close)
                slot = target(2 * i)
                catalog.add(slot)
                codes.append(secrets.token_urlsafe(32))
                keys.append(ec.generate_private_key(ec.SECP256R1()))
                catalog.invite("receiver", codes[i], "view" if i else "control", [slot.id])
                catalogs.append(catalog)
                app = application(
                    Manager(catalog, None), origin, dist,
                    peers=["https://third.invalid"] if i else [peer], receivers=[home] if i else [],
                )
                runner = web.AppRunner(app)
                await runner.setup()
                self.addAsyncCleanup(runner.cleanup)
                await web.SockSite(runner, sock, ssl_context=tls_for(sock.getsockname()[0], client)).start()

            async with asyncio.timeout(10), ClientSession() as session:
                async with session.get(home, ssl=client) as response:
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.headers["Content-Security-Policy"],
                                     "connect-src 'self' wss" + peer[5:] + "/native;")
                async with session.get(peer + "/native/status", ssl=client) as response:
                    self.assertEqual(response.status, 204)
                    self.assertNotIn("Access-Control-Allow-Origin", response.headers)
                with self.assertRaises(WSServerHandshakeError) as denied:
                    await session.ws_connect(peer + "/native", origin="https://third.invalid", ssl=client)
                self.assertEqual(denied.exception.status, 403)
                connections = []
                for i, (origin, _) in enumerate(endpoints):
                    ws = await session.ws_connect(origin + "/native", origin=home, ssl=client)
                    connections.append(ws)
                    nonce = (await ws.receive_json())["nonce"]
                    await ws.send_json(sign(keys[i], nonce, codes[i]))
                    state = await ws.receive_json()
                    self.assertEqual(state["mode"], "view" if i else "control")
                    self.assertEqual(state["peers"], [] if i else [peer])
                    self.assertEqual(state["slots"], [next(iter(catalogs[i].slots().values())).public()])
                a, b = connections
                catalogs[1].revoke("receiver")
                self.assertEqual((await b.receive()).type, WSMsgType.CLOSE)
                self.assertEqual(b.close_code, 4003)
                await a.send_json({"op": "ping", "time": 9})
                while (reply := await a.receive_json())["op"] == "state":
                    self.assertEqual(reply["peers"], [peer])
                self.assertEqual(reply, {"op": "pong", "time": 9})
                await a.close()
