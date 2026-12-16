"""Opt-in Linux viewer. Only the desktop portal can supply a PipeWire connection."""
import signal
import sys
import time
from threading import Event
from uuid import uuid4

BUS = "org.freedesktop.portal.Desktop"
ROOT = "/org/freedesktop/portal/desktop"
CAST = "org.freedesktop.portal.ScreenCast"
SESSION = "org.freedesktop.portal.Session"
REQUEST = "org.freedesktop.portal.Request"
WINDOW = 2


def window_node(streams):
    # ScreenCast v3 reports the selected type. Do not infer it from a name,
    # the requested mask, the desktop environment or the dimensions.
    if not isinstance(streams, list) or len(streams) != 1:
        raise ValueError("One window required")
    node, props = streams[0]
    if type(node) is not int or not 0 < node < 0xffffffff or props.get("source_type") != WINDOW:
        raise ValueError("Window not verified")
    return node


class Portal:
    def __init__(self):
        self.loop = GLib.MainLoop()
        self.closed = False
        self.session = None
        self.proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE,
                                                    None, BUS, ROOT, CAST, None)
        self.bus = self.proxy.get_connection()
        self.owner = self.proxy.get_name_owner()
        self.sender = self.bus.get_unique_name()[1:].replace(".", "_")
        self.proxy.connect("notify::g-name-owner", self.stop)
        self.bus.connect("closed", self.stop)
        GLib.unix_signal_add(GLib.PRIORITY_HIGH, signal.SIGTERM, self.stop)
        # The Electron parent holds this pipe open only for its own lifetime.
        GLib.io_add_watch(0, GLib.PRIORITY_HIGH, GLib.IO_HUP | GLib.IO_ERR, self.stop)

    def stop(self, *_):
        self.closed = True
        self.loop.quit()
        return False

    def close_handle(self, path, interface):
        if self.bus.is_closed() or self.proxy.get_name_owner() != self.owner:
            return
        try:
            self.bus.call_sync(self.owner, path, interface, "Close", None, None,
                               Gio.DBusCallFlags.NONE, 1000, None)
        except GLib.Error:
            pass  # Revocation also closes the handle.

    def request(self, method, signature, *args, **options):
        token = "wut" + uuid4().hex
        path = f"{ROOT}/request/{self.sender}/{token}"
        options["handle_token"] = GLib.Variant("s", token)
        reply = []

        def response(_bus, _sender, _path, _interface, _member, params):
            reply.append(params.unpack())
            self.loop.quit()

        # Subscribe before making the call. An immediate cancel may otherwise
        # beat delivery of the method's return value.
        sub = self.bus.signal_subscribe(self.owner, REQUEST, "Response", path, None,
                                        Gio.DBusSignalFlags.NONE, response)
        try:
            handle, = self.proxy.call_sync(method, GLib.Variant(signature, (*args, options)),
                                           Gio.DBusCallFlags.NONE, 10000, None).unpack()
            if handle != path:
                raise ValueError("Unexpected request")
            self.loop.run()
        finally:
            self.bus.signal_unsubscribe(sub)
            if not reply:
                self.close_handle(path, REQUEST)
        if self.closed or reply[0][0] == 1:
            raise SystemExit(0)
        if reply[0][0] != 0:
            raise ValueError("Picker failed")
        return reply[0][1]

    def choose(self):
        version = self.proxy.get_cached_property("version")
        available = self.proxy.get_cached_property("AvailableSourceTypes")
        if not self.owner or not version or version.unpack() < 3 or not available or not available.unpack() & WINDOW:
            raise ValueError("Window portal unavailable")
        token = "wut" + uuid4().hex
        result = self.request("CreateSession", "(a{sv})", session_handle_token=GLib.Variant("s", token))
        self.session = result["session_handle"]
        if self.session != f"{ROOT}/session/{self.sender}/{token}":
            self.session = None
            raise ValueError("Unexpected session")
        self.bus.signal_subscribe(self.owner, SESSION, "Closed", self.session, None,
                                  Gio.DBusSignalFlags.NONE, self.stop)
        self.request("SelectSources", "(oa{sv})", self.session, types=GLib.Variant("u", WINDOW),
                     multiple=GLib.Variant("b", False))
        result = self.request("Start", "(osa{sv})", self.session, "")
        node = window_node(result["streams"])
        handle, fds = self.proxy.call_with_unix_fd_list_sync(
            "OpenPipeWireRemote", GLib.Variant("(oa{sv})", (self.session, {})),
            Gio.DBusCallFlags.NONE, 10000, None, None)
        return node, fds.get(handle.unpack()[0])


def show(portal, pipeline, thai):
    # Create the viewer *after* selection so it cannot be its own source.
    window = Gtk.Window(title="Wut · " + ("ดูหน้าต่างในเครื่อง" if thai else "Local window viewer"))
    window.set_default_size(860, 540)
    window.connect("delete-event", portal.stop)
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin=10)
    window.add(box)
    sink = pipeline.get_by_name("view")
    picture = sink.get_property("widget")
    box.pack_start(picture, True, True, 0)
    status = Gtk.Label(label="รอภาพ" if thai else "Waiting for a frame")
    box.pack_start(status, False, False, 0)
    stop = Gtk.Button(label="หยุดแชร์" if thai else "Stop sharing")
    stop.connect("clicked", portal.stop)
    box.pack_end(stop, False, False, 0)
    last, rendered, clock = time.monotonic(), 0, "—"

    def check_frames():
        nonlocal last, rendered, clock
        count = sink.get_property("stats").get_value("rendered")
        if count != rendered:
            last, rendered, clock = time.monotonic(), count, time.strftime("%H:%M:%S")
        stalled = time.monotonic() - last > 1.5
        picture.set_visible(not stalled)
        state = ("ภาพหยุด" if thai else "Paused") if stalled else ("ดูเท่านั้น" if thai else "View only")
        status.set_text(state + (" · เฟรมล่าสุด " if thai else " · Last frame ") + clock)
        return True

    bus = pipeline.get_bus()
    bus.add_signal_watch()
    bus.connect("message::eos", portal.stop)
    errors = []

    def failed(*_):
        if not portal.closed:
            errors.append(True)
            portal.stop()

    bus.connect("message::error", failed)
    GLib.timeout_add(250, check_frames)

    started = Event()

    def play(element, *_):
        # pipewiresrc may block waiting for the compositor. Keep GTK and
        # D-Bus dispatching Stop, revocation and parent disconnect meanwhile.
        state = element.set_state(Gst.State.PLAYING)
        started.set()
        if state == Gst.StateChangeReturn.FAILURE:
            GLib.idle_add(failed)

    try:
        window.show_all()
        pipeline.call_async(play)
        portal.loop.run()
        if errors:
            raise RuntimeError("Video stream failed")
    finally:
        window.destroy()
        # Never block teardown on the same Gst state lock as a pending
        # first link. In that case the dedicated helper exits, closing its
        # only PipeWire fd and the portal session in run() below.
        if started.is_set():
            pipeline.set_state(Gst.State.NULL)
        bus.remove_signal_watch()


def run():
    Gst.init(None)
    # A single video source, no sound, encoder, file, monitor or network sink.
    pipeline = Gst.parse_launch("pipewiresrc name=window ! videoconvert ! "
                                "gtksink name=view sync=false enable-last-sample=false")
    portal = Portal()
    try:
        node, fd = portal.choose()
        source = pipeline.get_by_name("window")
        source.set_property("fd", fd)
        source.set_property("path", str(node))
        show(portal, pipeline, sys.argv[1:] == ["th"])
    finally:
        if portal.session:
            portal.close_handle(portal.session, SESSION)


if __name__ == "__main__":
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("Gst", "1.0")
    from gi.repository import Gio, GLib, Gst, Gtk
    run()
