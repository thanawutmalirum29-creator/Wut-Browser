"""Verify picker policy without contacting a real desktop or granting access."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


spec = importlib.util.spec_from_file_location("portal", Path(__file__).resolve().parents[1] /
                                              "desktop/window-share/portal.py")
portal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(portal)


class WindowPortalTest(unittest.TestCase):
    def setUp(self):
        self.client = object.__new__(portal.Portal)
        self.client.sender = "1_2"
        self.client.owner = ":1.1"
        self.client.bus = Mock()
        self.proxy = self.client.proxy = Mock()
        self.properties = {"version": 3, "AvailableSourceTypes": 3}
        self.proxy.get_cached_property.side_effect = lambda key: Mock(unpack=lambda: self.properties[key])
        self.client.request = Mock()
        self.client.request.side_effect = self.respond
        self.streams = [(42, {"source_type": 2})]
        self.proxy.call_with_unix_fd_list_sync.return_value = (Mock(unpack=lambda: [0]), Mock(get=lambda index: 12))
        self.gi = patch.dict(vars(portal), GLib=SimpleNamespace(Variant=lambda kind, value: value), Gio=Mock())
        self.gi.start()
        self.addCleanup(self.gi.stop)

    def respond(self, method, signature, *args, **options):
        if method == "CreateSession":
            return {"session_handle": f"{portal.ROOT}/session/1_2/{options['session_handle_token']}"}
        if method == "SelectSources":
            self.assertEqual(options, {"types": 2, "multiple": False})
            return {}
        self.assertEqual(method, "Start")
        return {"streams": self.streams}

    def test_one_explicit_window_only_and_fresh_session_each_time(self):
        self.assertEqual(self.client.choose(), (42, 12))
        first = self.client.session
        self.assertEqual(self.client.choose(), (42, 12))
        self.assertNotEqual(first, self.client.session)
        self.assertEqual(self.proxy.call_with_unix_fd_list_sync.call_count, 2)

    def test_no_picker_if_window_identity_cannot_be_confirmed(self):
        for version, types in [(2, 3), (3, 1), (4, 4), (3, 0)]:
            self.properties.update(version=version, AvailableSourceTypes=types)
            with self.subTest(version=version, types=types), self.assertRaises(ValueError):
                self.client.choose()
        self.client.request.assert_not_called()

    def test_never_open_pipewire_on_unknown_monitor_virtual_or_multiple_sources(self):
        for streams in [[], self.streams * 2, [(8, {})], [(8, {"source_type": 1})],
                        [(8, {"source_type": 4})], [(0xffffffff, {"source_type": 2})]]:
            self.streams = streams
            with self.subTest(streams=streams), self.assertRaises(ValueError):
                self.client.choose()
        self.proxy.call_with_unix_fd_list_sync.assert_not_called()

    def test_cancel_does_not_open_remote(self):
        self.client.request.side_effect = SystemExit(0)
        with self.assertRaises(SystemExit):
            self.client.choose()
        self.proxy.call_with_unix_fd_list_sync.assert_not_called()

    def test_stop_during_first_link_never_waits_on_the_gstreamer_state_lock(self):
        with patch.dict(vars(portal), GLib=Mock(), Gtk=Mock(), Gst=Mock()):
            for linked in (False, True):
                with self.subTest(linked=linked):
                    viewer, pipeline = Mock(), Mock()
                    if linked:
                        pipeline.call_async.side_effect = lambda play: play(pipeline)
                    portal.show(viewer, pipeline, False)
                    pipeline.call_async.assert_called_once()
                    viewer.loop.run.assert_called_once()
                    pipeline.get_bus().remove_signal_watch.assert_called_once()
                    if linked:
                        pipeline.set_state.assert_called_with(portal.Gst.State.NULL)
                    else:
                        pipeline.set_state.assert_not_called()
