"""Explicit, non-transitive trust between a receiver site and a broker."""

import ipaddress
import re
from urllib.parse import urlsplit


def peer_origin(value):
    # Only canonical origins. Never place owner-supplied paths, wildcards or
    # credentials in CSP. Keep development HTTP on the IPv4 loopback only.
    parsed = urlsplit(value)
    host = parsed.hostname
    if not host or len(host) > 253 or parsed.scheme not in ("http", "https"):
        raise ValueError("Expected an HTTPS origin")
    if parsed.scheme == "http" and host != "127.0.0.1":
        raise ValueError("HTTP is restricted to 127.0.0.1")
    if not all(re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s) for s in host.split(".")):
        raise ValueError("Invalid DNS name")
    if re.fullmatch(r"(?:[0-9]+|0x[a-f0-9]+)", host.split(".")[-1]):
        if str(ipaddress.IPv4Address(host)) != host:
            raise ValueError("Non-canonical IPv4 address")
    port = parsed.port
    if port == 0:
        raise ValueError("Invalid TCP port")
    expected = parsed.scheme + "://" + host
    if port and port != (443 if parsed.scheme == "https" else 80):
        expected += ":" + str(port)
    if value != expected:
        raise ValueError("Use an exact origin without trailing slash or default port")
    return value


def trusted(origin, entries):
    result = tuple(dict.fromkeys(peer_origin(item) for item in entries))
    if origin in result or any(item.split(":")[0] != origin.split(":")[0] for item in result):
        raise ValueError("Use distinct origins with the same scheme")
    return result


def receiver_policy(policy, peers):
    if not peers:
        return policy
    directive = "connect-src 'self';"
    if policy.count(directive) != 1:
        raise ValueError("Unknown receiver connection policy")
    targets = " ".join("ws" + item[4:] + "/native" for item in peers)
    return policy.replace(directive, "connect-src 'self' " + targets + ";")
