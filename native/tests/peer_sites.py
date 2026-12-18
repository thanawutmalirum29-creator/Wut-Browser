"""Two loopback sites for direct, separately authorized broker connections."""

from host import application
from runtime import ROOT


def site(manager, first):
    a, b = "http://127.0.0.1:18436", "http://127.0.0.1:18437"
    return application(manager, a if first else b, ROOT.parent / "web/dist",
                       peers=[b] if first else [], receivers=[] if first else [a])
