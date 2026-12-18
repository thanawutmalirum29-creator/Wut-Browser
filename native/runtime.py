"""Native runtime boundary. Only the owner provisions targets, never the receiver."""

import asyncio
import hashlib
import json
import os
import re
import sqlite3
import time
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Protocol

ROOT = Path(__file__).resolve().parent
HEIGHTS = (144, 240, 360, 480, 720, 1080)
RATES = (1, 5, 10, 15, 30, 60)


@dataclass(frozen=True)
class Slot:
    id: str
    host: str
    serial: str
    user: int
    vm: str
    package: str
    pin: str
    uid: int
    model: str
    app: str
    width: int
    height: int
    density: int

    def public(self):
        return {
            k: v
            for k, v in asdict(self).items()
            if k not in ("serial", "pin", "package", "uid")
        }


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def label(value, optional=False):
    if (
        not isinstance(value, str)
        or len(value) > 60
        or not value.isprintable()
        or not (optional or value.strip())
    ):
        raise ValueError("Invalid label")
    return value.strip()


class Catalog:
    def __init__(self, path):
        self.db = sqlite3.connect(path, timeout=2)
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS slots (
                id TEXT PRIMARY KEY, host TEXT, serial TEXT, user INTEGER, vm TEXT, package TEXT,
                pin TEXT UNIQUE, uid INTEGER, model TEXT, app TEXT, width INTEGER, height INTEGER,
                density INTEGER, UNIQUE(serial,user,package), UNIQUE(host,user,package));
            CREATE TABLE IF NOT EXISTS instances (
                id TEXT PRIMARY KEY, slot TEXT UNIQUE REFERENCES slots(id), name TEXT, category TEXT);
            CREATE TABLE IF NOT EXISTS grants (
                receiver TEXT PRIMARY KEY, hash TEXT UNIQUE, access TEXT, slots TEXT);
            CREATE TABLE IF NOT EXISTS devices (
                hash TEXT PRIMARY KEY REFERENCES grants(hash) ON DELETE CASCADE, key BLOB NOT NULL);
        """)

    def slots(self):
        return {
            s.id: s
            for s in map(lambda row: Slot(*row), self.db.execute("SELECT * FROM slots"))
        }

    def add(self, slot):
        for s in self.slots().values():
            if (s.host == slot.host) != (s.serial == slot.serial) or (
                s.host == slot.host and s.vm != slot.vm
            ):
                raise ValueError("Host ID and device binding conflict")
            if s.vm and s.vm == slot.vm and s.host != slot.host:
                raise ValueError("Use a distinct persistent VM ID")
        with self.db:
            self.db.execute(
                "INSERT INTO slots VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                tuple(asdict(slot).values()),
            )

    def invite(self, receiver, secret, mode, slots):
        if (
            not slots
            or not set(slots) <= self.slots().keys()
            or mode not in ("control", "view")
        ):
            raise ValueError("Unknown slot or access mode")
        with self.db:
            self.db.execute(
                "INSERT INTO grants VALUES (?,?,?,?)",
                (label(receiver), digest(secret), mode, json.dumps(slots)),
            )

    def bind(self, token_hash, key):
        self.authorize(token_hash)
        with self.db:
            self.db.execute(
                "INSERT OR IGNORE INTO devices VALUES (?,?)", (token_hash, key)
            )
            saved = self.db.execute(
                "SELECT key FROM devices WHERE hash=?", (token_hash,)
            ).fetchone()
            if not saved or saved[0] != key:
                raise PermissionError

    def revoke(self, receiver):
        with self.db:
            self.db.execute("DELETE FROM grants WHERE receiver=?", (receiver,))

    def authorize(self, token_hash):
        row = self.db.execute(
            "SELECT access,slots FROM grants WHERE hash=?", (token_hash,)
        ).fetchone()
        if not row:
            raise PermissionError
        return row[0], set(json.loads(row[1]))

    def instances(self):
        return {
            r[0]: dict(id=r[0], slot=r[1], name=r[2], group=r[3])
            for r in self.db.execute("SELECT * FROM instances")
        }

    def create(self, slot, name, group):
        key = str(uuid.uuid4())
        with self.db:
            self.db.execute(
                "INSERT INTO instances VALUES (?,?,?,?)",
                (key, slot, label(name), label(group, True)),
            )
        return key

    def edit(self, key, name, group):
        with self.db:
            self.db.execute(
                "UPDATE instances SET name=?, category=? WHERE id=?",
                (label(name), label(group, True), key),
            )

    def remove(self, key):
        with self.db:
            self.db.execute("DELETE FROM instances WHERE id=?", (key,))


async def read_packet(reader):
    async def block(limit):
        length = int.from_bytes(await reader.readexactly(4), "big")
        if length > limit:
            raise ValueError("Oversized bridge packet")
        return await reader.readexactly(length)

    return json.loads(await block(8192)), await block(4 * 1024 * 1024)


def diagnostics(args):
    # Only opt into local stderr for the disposable Counter agent. Never log
    # general ADB commands, app output, credentials or user input.
    if (
        os.environ.get("WUT_COUNTER_DIAGNOSTICS") == "1"
        and args[8:9] == ("dev.wut.nativehost.Bridge",)
        and args[10:11] == ("dev.wut.fixture",)
    ):
        return None
    return asyncio.subprocess.DEVNULL


async def execute(*args, timeout=45):
    process = await asyncio.create_subprocess_exec(
        *args,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=diagnostics(args),
    )
    try:
        stdout, _ = await asyncio.wait_for(process.communicate(), timeout)
        if process.returncode:
            raise RuntimeError(
                "Check ADB permission, installation, profile and screen lock"
            )
        return stdout
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


def bridge(serial, user, package, *args):
    if (
        not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+", package)
        or not 0 <= user < 21474
    ):
        raise ValueError("Invalid Android user or package")
    jar = ROOT / "build/bridge.jar"
    remote = (
        "/data/local/tmp/wut-" + hashlib.sha256(jar.read_bytes()).hexdigest() + ".jar"
    )
    return (
        "adb",
        "-s",
        serial,
        "shell",
        "-T",
        "CLASSPATH=" + remote,
        "app_process",
        "/",
        "dev.wut.nativehost.Bridge",
        str(user),
        package,
        *map(str, args),
    )


async def provision(args):
    call = bridge(args.serial, args.user, args.package)
    # Concurrent approvals can target the same content-addressed JAR. Publish
    # only complete files so a second push cannot truncate an active reader.
    remote = call[5].split("=")[1]
    pending = remote + "." + uuid.uuid4().hex
    await execute(
        "adb",
        "-s",
        args.serial,
        "push",
        str(ROOT / "build/bridge.jar"),
        pending,
    )
    await execute("adb", "-s", args.serial, "shell", "mv", pending, remote)
    reader = asyncio.StreamReader()
    reader.feed_data(await execute(*call, timeout=180))
    reader.feed_eof()
    info, _ = await read_packet(reader)
    if not re.fullmatch("[a-f0-9]{64}", info["pin"]):
        raise ValueError("Invalid installation")
    return Slot(
        str(uuid.uuid4()),
        label(args.host),
        args.serial,
        args.user,
        label(args.vm, True),
        args.package,
        info["pin"],
        info["uid"],
        info["model"],
        info["app"][:60],
        args.width,
        args.height,
        args.density,
    )


class NativeRuntime(Protocol):
    async def open(self, slot: Slot): ...
    async def stop(self, slot: Slot): ...


class AndroidRuntime:
    """The same Android agent runs on owner-selected profiles and persistent AVDs."""

    async def open(self, slot):
        args = bridge(
            slot.serial,
            slot.user,
            slot.package,
            slot.pin,
            slot.width,
            slot.height,
            slot.density,
            hashlib.sha256((ROOT / "build/fixture.apk").read_bytes()).hexdigest()
            if slot.package == "dev.wut.fixture"
            else "-",
        )
        return await asyncio.create_subprocess_exec(
            *args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=diagnostics(args),
        )

    async def stop(self, slot):
        await execute(
            *bridge(slot.serial, slot.user, slot.package, slot.pin, "stop"), timeout=180
        )


class Instance:
    def __init__(self, slot, runtime: NativeRuntime):
        self.slot, self.runtime = slot, runtime
        self.status = "stopped"
        self.run = ""
        self.display = None
        self.reader = self.proc = self.viewer = None
        self.lock = asyncio.Lock()
        self.metrics = {}
        self.last_seen = 0
        self.encoder = None
        self.limit = 0
        self.observed_error = None
        self.visible = False
        self.video_size = self.rate = 0
        self.generation = 0
        self.can_input = False
        self.targeted_input = False
        self.detaching = False

    def state(self):
        return dict(
            status=self.status,
            run=self.run,
            display=self.display,
            encoder=self.encoder,
            streaming=bool(self.viewer and self.viewer.fresh()),
            hardwareLimit=self.limit,
            canInput=self.can_input,
            metrics=self.metrics,
            observedError=self.observed_error,
            visible=self.visible,
            height=self.video_size if self.encoder else None,
            fps=self.rate if self.encoder else None,
        )

    def write(self, op, **body):
        if self.proc is not None and not self.proc.stdin.is_closing():
            if self.proc.stdin.transport.get_write_buffer_size() > 65536:
                self.proc.stdin.close()
                return
            if op in ("video", "pause"):
                # Frames already buffered in ADB belong to the previous viewer.
                self.generation += 1
                body["generation"] = self.generation
            self.proc.stdin.write((json.dumps(dict(op=op, **body)) + "\n").encode())

    async def read(self):
        try:
            while True:
                msg, data = await read_packet(self.proc.stdout)
                self.last_seen = time.monotonic()
                if "visible" in msg:
                    self.visible = msg["visible"]
                    if not self.visible or msg.get("idle"):
                        self.encoder = None
                        if self.viewer:
                            self.viewer.blank()
                    self.status = "running" if self.visible else "hidden"
                if msg.get("observedError") in ("anr", "crash"):
                    self.observed_error = msg["observedError"]
                if "thermal" in msg:
                    self.metrics["thermal"] = msg["thermal"]
                if (data or "encoder" in msg) and msg.get(
                    "generation"
                ) != self.generation:
                    continue
                if "encoder" in msg:
                    self.encoder = msg["encoder"]
                    self.video_size, self.rate = msg["height"], msg["fps"]
                if data and self.viewer and self.visible:
                    self.viewer.frame(msg, data)
        except (EOFError, OSError, ValueError, asyncio.IncompleteReadError):
            pass
        finally:
            self.visible = False
            self.can_input = self.targeted_input = False
            self.encoder = self.display = None
            self.status = "disconnected"
            if self.viewer:
                await self.viewer.close()

    async def start(self):
        if self.proc is not None and self.proc.returncode is None:
            if self.status not in ("disconnected", "unresponsive"):
                return
        await self.detach()
        self.status = "starting"
        self.observed_error = None
        self.run = str(uuid.uuid4())
        try:
            self.proc = await self.runtime.open(self.slot)
            msg, _ = await asyncio.wait_for(read_packet(self.proc.stdout), 180)
            if type(msg.get("display")) is not int or msg["display"] <= 0:
                raise ValueError("Private display unavailable")
            self.display = msg["display"]
            self.targeted_input = msg.get("targetedInput") is True
            self.can_input = msg.get("canInput") is True and (
                self.targeted_input or self.slot.package == "dev.wut.fixture"
            )
            self.limit = msg["hardwareLimit"]
            self.last_seen = time.monotonic()
            self.reader = asyncio.create_task(self.read())
            self.write("ping")
        except BaseException:
            await self.detach()
            self.status = "unavailable"
            raise

    async def detach(self):
        self.detaching = True
        try:
            await self._detach()
        finally:
            self.detaching = False

    async def _detach(self):
        if self.viewer:
            await self.viewer.close()
        if self.proc:
            self.proc.stdin.close()
            try:
                await asyncio.wait_for(self.proc.wait(), 5)
            except TimeoutError:
                self.proc.kill()
                await self.proc.wait()
            if self.reader:
                self.reader.cancel()
                await asyncio.gather(self.reader, return_exceptions=True)
            self.proc = self.reader = None
        self.display = self.encoder = None
        self.targeted_input = self.can_input = self.visible = False

    async def stop(self):
        await self.detach()
        self.status = "unavailable"
        await self.runtime.stop(self.slot)
        self.status = "stopped"
        self.run = ""

    def tick(self):
        if self.reader and not self.reader.done():
            if time.monotonic() - self.last_seen > 15:
                if self.visible:
                    self.visible = False
                    self.encoder = None
                    if self.viewer:
                        self.viewer.blank()
                    self.write("pause")
                self.status = "unresponsive"
            self.write("ping")
