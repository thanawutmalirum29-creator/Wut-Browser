"""Owner-run LAN broker. Only the local CLI can register devices and grant access."""

import argparse
import asyncio
import base64
import json
import os
import secrets
import ssl
import time
from pathlib import Path

from aiohttp import WSMsgType, web
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils

from budget import Admission, read_budgets
from origins import receiver_policy, trusted
from performance import monitor
from runtime import ROOT, AndroidRuntime, Catalog, Instance, digest, execute, provision
from stream import Stream, event


class Manager:
    def __init__(self, catalog, runtime, recover_adb=False, limits=None):
        self.catalog, self.runtime = catalog, runtime
        self.live = {}
        self.recover_adb = recover_adb
        self.admission = Admission(limits or {})

    def get(self, row):
        if row["id"] not in self.live:
            slot = self.catalog.slots()[row["slot"]]
            self.live[row["id"]] = Instance(slot, self.runtime)
        return self.live[row["id"]]

    def encoder_available(self, candidate):
        # Count reservations as soon as we ask the bridge, before MediaCodec's
        # response. Separate receivers may share one Android device.
        in_use = sum(
            1
            for inst in self.live.values()
            if inst is not candidate
            and inst.slot.serial == candidate.slot.serial
            and inst.viewer
            and inst.viewer.settings
            and inst.viewer.settings[2]
        )
        return in_use < candidate.limit

    async def run(self):
        workers = {}
        try:
            while True:
                for inst in self.live.values():
                    inst.tick()
                    serial = inst.slot.serial
                    if serial not in workers:
                        workers[serial] = asyncio.create_task(
                            monitor(serial, self.live)
                        )
                await asyncio.sleep(1)
        finally:
            for w in workers.values():
                w.cancel()
            await asyncio.gather(*workers.values(), return_exceptions=True)
            await asyncio.gather(*(i.detach() for i in self.live.values()))


class Peer:
    def __init__(self, manager, ws, token, peers=()):
        self.peers = peers
        self.manager, self.ws = manager, ws
        self.catalog = manager.catalog
        self.hash = digest(token)
        self.mode, self.slots = self.catalog.authorize(self.hash)
        self.streams = {}
        self.focus = None
        self.last = time.monotonic()
        self.pending = set()
        self.recovering = {}
        self.event_count, self.window = 0, self.last

    def allowed(self, slot):
        try:
            return (
                slot in self.slots
                and not self.ws.closed
                and self.catalog.authorize(self.hash) == (self.mode, self.slots)
            )
        except PermissionError:
            return False

    def select(self, key):
        if self.focus == key:
            return
        old = self.streams.get(self.focus)
        if old:
            old.instance.write("release")
        self.focus = key
        for stream in self.streams.values():
            stream.adjust()

    async def state(self):
        if not self.allowed(next(iter(self.slots))):
            await self.ws.close(code=4003)
            return
        if time.monotonic() - self.last > 10:
            await self.ws.close(code=4001)
            return
        slots = [
            s.public() for s in self.catalog.slots().values() if s.id in self.slots
        ]
        instances = []
        for row in self.catalog.instances().values():
            if row["slot"] not in self.slots:
                continue
            inst = self.manager.get(row)
            stream = self.streams.get(row["id"])
            if stream:
                stream.adjust()
            instances.append(
                dict(
                    **row,
                    **inst.state(),
                    mine=stream.token if stream else None,
                    busy=inst.viewer is not None and not stream,
                )
            )
        await self.ws.send_json(
            dict(op="state", mode=self.mode, slots=slots, instances=instances, peers=self.peers)
        )

    async def heartbeat(self):
        while not self.ws.closed:
            selected = self.streams.get(self.focus)
            if time.monotonic() - self.last > 3 or (selected and not selected.fresh()):
                self.select(None)
            await self.state()
            await asyncio.sleep(1)

    def lost(self, stream):
        # Only an unexpected end of a live, viewed session can arm recovery.
        # Closing a viewer, a deliberate stop or removing an instance cannot.
        inst, key = stream.instance, stream.key
        if (
            not self.manager.recover_adb or self.mode != "control"
            or inst.detaching or inst.lock.locked() or inst.observed_error or not stream.last
            or key in self.recovering or not self.allowed(inst.slot.id)
        ):
            return
        task = asyncio.create_task(self.recover(key, inst, inst.run))
        self.recovering[key] = task
        task.add_done_callback(lambda _: self.recovering.pop(key, None))

    async def recover(self, key, inst, run):
        def eligible():
            row = self.catalog.instances().get(key)
            return (
                row and row["slot"] == inst.slot.id and self.manager.live.get(key) is inst
                and self.mode == "control" and self.allowed(inst.slot.id)
                and time.monotonic() - self.last < 5
                and inst.run == run and inst.status == "disconnected"
                and not inst.viewer and not inst.lock.locked()
            )

        # Probe transport only. Never push a JAR, approve a new binding, dismiss
        # a lock screen, force-stop a process or replay any input on recovery.
        # ADB becomes available well before Android can validate the package
        # after a guest restart. Wait for boot without consuming the one launch.
        for delay in (2, 3, 5, 10, 15, 20, 30):
            await asyncio.sleep(delay)
            if not eligible():
                return
            try:
                state = await execute(
                    "adb", "-s", inst.slot.serial, "shell", "getprop", "sys.boot_completed", timeout=3
                )
            except (OSError, RuntimeError, TimeoutError):
                continue
            if state.strip() != b"1":
                continue
            if not eligible():
                return
            async with inst.lock:
                try:
                    # One start with the original pin. The bridge checks device,
                    # user serial, package, UID and installation before launch.
                    await self.manager.admission.start(
                        inst, self.manager.live,
                        lambda: self.allowed(inst.slot.id) and time.monotonic() - self.last < 5,
                    )
                except (OSError, ValueError, EOFError, RuntimeError, TimeoutError):
                    return
            return

    async def lifecycle(self, op, row, msg):
        key = row["id"]
        inst = self.manager.get(row)
        if inst.lock.locked():
            raise ValueError
        async with inst.lock:
            if (
                not self.allowed(row["slot"])
                or self.catalog.instances().get(key) != row
            ):
                raise PermissionError
            if msg["run"] != inst.run:
                raise ValueError
            if op == "edit":
                self.catalog.edit(key, msg["name"], msg["group"])
            elif op == "remove" and inst.status == "stopped":
                self.catalog.remove(key)
                self.manager.live.pop(key, None)
            elif op in ("start", "stop", "restart"):
                if op != "start":
                    await inst.stop()
                if op != "stop" and self.allowed(row["slot"]):
                    await self.manager.admission.start(
                        inst, self.manager.live, lambda: self.allowed(row["slot"])
                    )
            else:
                raise ValueError
        if self.allowed(row["slot"]):
            await self.state()

    async def handle(self, msg):
        now = time.monotonic()
        if now - self.window >= 1:
            self.window, self.event_count = now, 0
        self.event_count += 1
        if self.event_count > 600:
            self.select(None)
            await self.ws.close(code=4008)
            return
        op = msg["op"]
        if op == "ping":
            self.last = time.monotonic()
            await self.ws.send_json(dict(op="pong", time=msg["time"]))
            return
        if op == "create":
            if self.mode != "control" or not self.allowed(msg["slot"]):
                raise PermissionError
            key = self.catalog.create(msg["slot"], msg["name"], msg["group"])
            await self.state()
            await self.ws.send_json(dict(op="created", id=key))
            return
        key = msg["id"]
        row = self.catalog.instances()[key]
        if not self.allowed(row["slot"]):
            raise PermissionError
        inst = self.manager.get(row)
        if op in ("start", "stop", "restart", "edit", "remove"):
            if self.mode != "control" or len(self.pending) >= len(self.slots):
                raise PermissionError
            # A slow or unplugged device must not block other hosts or input releases.
            task = asyncio.create_task(self.guarded(self.lifecycle(op, row, msg), key))
            self.pending.add(task)
            task.add_done_callback(self.pending.discard)
            return
        if op == "watch":
            if (
                inst.run != msg["run"]
                or not inst.visible
                or inst.viewer
                or inst.lock.locked()
            ):
                raise ValueError
            stream = Stream(self, key, inst, msg["token"])
            if any(s.token == stream.token for s in self.streams.values()):
                raise ValueError
            inst.viewer = self.streams[key] = stream
            try:
                stream.quality(msg)
                if msg.get("offer"):
                    stream.negotiation = asyncio.create_task(
                        self.negotiate(stream, msg["offer"])
                    )
                else:
                    await stream.begin(None)
            except BaseException:
                await stream.close()
                raise
            return
        stream = self.streams[key]
        if msg["token"] != stream.token:
            raise PermissionError
        if op == "pause":
            await stream.close()
        elif op == "quality":
            stream.quality(msg)
        elif self.mode != "control" or not inst.can_input:
            raise PermissionError
        elif op == "release":
            if self.focus == key:
                self.select(None)
        elif op == "focus" and stream.fresh():
            self.select(key)
        elif op == "event" and stream.fresh() and self.focus == key:
            inst.write("event", **event(msg))
        else:
            raise PermissionError

    async def negotiate(self, stream, offer):
        try:
            async with asyncio.timeout(8):
                await stream.begin(offer)
        except Exception:
            if stream.authorized():
                await self.ws.send_json(dict(op="fallback", token=stream.token))
            await stream.close()

    async def guarded(self, call, key):
        try:
            await call
        except Exception:
            if not self.ws.closed:
                await self.ws.send_json(
                    dict(op="error", id=key if isinstance(key, str) else None)
                )

    async def serve(self):
        heartbeat = asyncio.create_task(self.heartbeat())
        try:
            async for message in self.ws:
                if message.type != WSMsgType.TEXT:
                    break
                obj = json.loads(message.data)
                if not isinstance(obj, dict):
                    break
                await self.guarded(self.handle(obj), obj.get("id"))
        finally:
            heartbeat.cancel()
            self.select(None)
            await asyncio.gather(
                heartbeat,
                *(s.close() for s in list(self.streams.values())),
                return_exceptions=True,
            )
            recovery = list(self.recovering.values())
            for task in recovery:
                task.cancel()
            await asyncio.gather(*recovery, *self.pending, return_exceptions=True)


def verify_device(catalog, challenge, auth):
    raw = base64.b64decode(auth["key"], validate=True)
    sig = base64.b64decode(auth["signature"], validate=True)
    if len(raw) != 65 or len(sig) != 64 or not isinstance(auth["token"], str):
        raise PermissionError
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
    signature = utils.encode_dss_signature(
        int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")
    )
    key.verify(
        signature, ("Wut Native v1 " + challenge).encode(), ec.ECDSA(hashes.SHA256())
    )
    catalog.bind(digest(auth["token"]), raw)


def application(manager, origin, dist, *, peers=(), receivers=()):
    peers = trusted(origin, peers)
    receivers = trusted(origin, receivers)
    app = web.Application()

    async def status(request):
        # Capability discovery only. No identity, inventory, credentials or CORS.
        if request.host != origin.split("://")[1]:
            raise web.HTTPForbidden()
        return web.Response(
            status=204, headers={"Cache-Control": "no-store", "Wut-Native": "1"}
        )

    async def socket(request):
        origins = request.headers.getall("Origin", [])
        if (
            len(origins) != 1 or origins[0] not in (origin, *receivers)
            or request.host != origin.split("://")[1]
        ):
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(max_msg_size=32768, compress=False, heartbeat=8)
        await ws.prepare(request)
        try:
            challenge = secrets.token_hex(32)
            await ws.send_json(dict(op="challenge", nonce=challenge))
            auth = await ws.receive_json(timeout=8)
            verify_device(manager.catalog, challenge, auth)
            # Only the locally served workspace discovers peers. A secondary
            # broker cannot redirect the receiver to a third invitation field.
            local = origins[0] == origin
            await Peer(manager, ws, auth["token"], peers if local else ()).serve()
        except (
            KeyError,
            TypeError,
            ValueError,
            PermissionError,
            TimeoutError,
            InvalidSignature,
        ):
            await ws.close(code=4003)
        return ws

    async def asset(request):
        path = request.match_info["path"] or "index.html"
        file = (dist / path).resolve()
        if file.is_dir():
            file = file / "index.html"
        if (
            not file.resolve().is_relative_to(dist)
            or not file.is_file()
            or path.startswith("_")
        ):
            raise web.HTTPNotFound()
        headers = {"Cache-Control": "no-cache"}
        applies = False
        for line in (dist / "_headers").read_text().splitlines():
            if line.startswith("/"):
                applies = line in ("/*", "/" + path)
            elif applies and ": " in line:
                name, value = line.strip().split(": ", 1)
                headers[name] = value
        if path == "index.html" and peers:
            name = "Content-Security-Policy"
            headers[name] = receiver_policy(headers[name], peers)
        return web.FileResponse(file, headers=headers)

    async def lifetime(app):
        task = asyncio.create_task(manager.run())
        yield
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    app.cleanup_ctx.append(lifetime)
    app.router.add_get("/native/status", status)
    app.router.add_get("/native", socket)
    app.router.add_get("/{path:.*}", asset)
    return app


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=ROOT / "private/host.db")
    sub = parser.add_subparsers(dest="action", required=True)
    add = sub.add_parser("approve")
    for field in ("serial", "host", "package"):
        add.add_argument("--" + field, required=True)
    add.add_argument("--vm", default="")
    add.add_argument("--user", type=int, required=True)
    add.add_argument("--width", type=int, default=400)
    add.add_argument("--height", type=int, default=720)
    add.add_argument("--density", type=int, default=160)
    invite = sub.add_parser("invite")
    invite.add_argument("receiver")
    invite.add_argument("mode", choices=("view", "control"))
    invite.add_argument("slots", nargs="+")
    sub.add_parser("revoke").add_argument("receiver")
    sub.add_parser("list")
    serve = sub.add_parser("serve")
    serve.add_argument("--bind", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8341)
    serve.add_argument("--cert")
    serve.add_argument("--peer", action="append", default=[], help="Secondary broker origin")
    serve.add_argument("--receiver-origin", action="append", default=[],
                       help="Trusted receiver site allowed to pair over WebSocket")
    serve.add_argument("--key")
    serve.add_argument("--limits", type=Path, help="Private JSON file with per-host limits")
    serve.add_argument("--recover-adb", action="store_true",
                       help="Reopen a disconnected, actively controlled display once on the same installation")
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    catalog = Catalog(args.db)
    if args.action == "approve":
        if (
            any(
                value % 2 or not 144 <= value <= 1920
                for value in (args.width, args.height)
            )
            or not 100 <= args.density <= 640
        ):
            parser.error("Invalid virtual display dimensions")
        slot = asyncio.run(provision(args))
        catalog.add(slot)
        print(slot.public())
    elif args.action == "invite":
        token = secrets.token_urlsafe(32)
        catalog.invite(args.receiver, token, args.mode, args.slots)
        print(token)
    elif args.action == "revoke":
        catalog.revoke(args.receiver)
    elif args.action == "list":
        for slot in catalog.slots().values():
            print(slot.public())
        print(catalog.instances())
    else:
        tls = None
        if args.cert and args.key:
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(args.cert, args.key)
        elif args.bind != "127.0.0.1":
            parser.error(
                "A trusted HTTPS certificate and private key are required for LAN access"
            )
        scheme = "https" if tls else "http"
        origin = scheme + "://" + args.bind
        if args.port != (443 if tls else 80):
            origin += ":" + str(args.port)
        dist = (ROOT.parent / "web/dist").resolve()
        if not (dist / "_headers").exists():
            parser.error("Build web/dist first")
        limits = read_budgets(args.limits, catalog) if args.limits else {}
        manager = Manager(catalog, AndroidRuntime(), args.recover_adb, limits)
        app = application(manager, origin, dist, peers=args.peer, receivers=args.receiver_origin)
        web.run_app(
            app, host=args.bind, port=args.port, ssl_context=tls, access_log=None
        )


if __name__ == "__main__":
    main()
