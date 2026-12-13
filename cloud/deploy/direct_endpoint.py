"""Discover public endpoints without credentials, DNS writes or billed resources."""
import http.client
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys

DNS = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
BLOCKED = ("local", "localhost", "internal", "home", "lan", "invalid", "arpa")
SPECIAL = ("192.0.0.", "192.88.99.", "192.175.48.", "192.31.196.", "192.52.193.")


def public(value):
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return False
    return (ip.is_global and not ip.is_multicast and not ip.is_reserved and
            value != "168.63.129.16" and not value.startswith(SPECIAL) and
            (ip.version == 4 or ip in ipaddress.ip_network("2000::/3")))


def hostname(value):
    name = value.lower().removeprefix("https://").removesuffix("/")
    if len(name) <= 253 and DNS.fullmatch(name) and name.split(".")[-1] not in BLOCKED:
        return name
    if ":" not in name and public(name):
        return name
    raise ValueError("Expected a public DNS name or public IPv4 address on HTTPS port 443")


def metadata(path, headers=None, method="GET"):
    # Never follow redirects or send the short-lived IMDSv2 token via an HTTP proxy.
    client = http.client.HTTPConnection("169.254.169.254", timeout=1)
    try:
        client.request(method, path, headers=headers or {})
        result = client.getresponse()
        if result.status == 200:
            return result.read(512).decode("ascii").strip()
    except (OSError, http.client.HTTPException, UnicodeError):
        pass
    finally:
        client.close()
    return ""


def provider(read):
    token = read("/latest/api/token", {"X-aws-ec2-metadata-token-ttl-seconds": "60"}, "PUT")
    if token and token.isprintable():
        headers = {"X-aws-ec2-metadata-token": token}
        return (read("/latest/meta-data/public-ipv4", headers),
                read("/latest/meta-data/public-hostname", headers))
    address = read("/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip",
                   {"Metadata-Flavor": "Google"})
    if public(address):
        return address, ""
    address = read("/metadata/instance/network/interface/0/ipv4/ipAddress/0/publicIpAddress"
                   "?api-version=2021-02-01&format=text", {"Metadata": "true"})
    return address, ""


def addresses():
    try:
        data = subprocess.check_output(["ip", "-j", "-4", "address", "show", "scope", "global"],
                                       timeout=3, stderr=subprocess.DEVNULL)
        return [a["local"] for nic in json.loads(data) for a in nic["addr_info"] if a["family"] == "inet"]
    except (OSError, subprocess.SubprocessError, ValueError, KeyError):
        try:
            return socket.gethostbyname_ex(socket.gethostname())[2]
        except OSError:
            return []


def resolve(name):
    return {row[4][0] for row in socket.getaddrinfo(name, 443, type=socket.SOCK_STREAM)}


def candidates(explicit, env, local, read=metadata, lookup=resolve, fqdn=socket.getfqdn):
    """Yield validated (mode, hostname, bind, port). No shell syntax or credentials."""
    def direct(name):
        return ("ip" if public(name) else "dns", name, "-", "-")

    configured = explicit or env.get("WUT_DIRECT_ORIGIN")
    if configured:
        yield direct(hostname(configured))
        return
    managed = env.get("WUT_PUBLIC_HTTPS_URL")
    pod = env.get("RUNPOD_POD_ID")
    if managed or pod:
        port = env.get("WUT_PROXY_PORT", "8080")
        if not re.fullmatch(r"[1-9][0-9]{0,4}", port) or int(port) > 65535:
            raise ValueError("Invalid provider HTTP port")
        if not managed:
            if not re.fullmatch(r"[a-z0-9-]{1,48}", pod):
                raise ValueError("Invalid RunPod pod ID")
            managed = f"https://{pod}-{port}.proxy.runpod.net"
        if not managed.startswith("https://"):
            raise ValueError("Provider must terminate HTTPS")
        # Never expose the cleartext backend on all interfaces or a public IP.
        private = [ip for ip in local if ip.startswith(("10.", "192.168.")) or
                   ipaddress.ip_address(ip) in ipaddress.ip_network("172.16.0.0/12")]
        bind = env.get("WUT_PROXY_BIND", private[0] if pod and private else "127.0.0.1")
        if bind != "127.0.0.1" and bind not in private:
            raise ValueError("Bind the provider backend to a local private IP or loopback")
        yield "proxy", hostname(managed), bind, port
        return
    address, name = provider(read)
    ips = list(dict.fromkeys(a for a in [address, *local] if public(a) and ":" not in a))
    # Never request a certificate for a guessed name pointing to somebody else.
    for raw in dict.fromkeys([name, fqdn()]):
        try:
            domain = hostname(raw)
            if public(domain):
                continue
            records = lookup(domain)
            if records and records.intersection(ips) and all(public(ip) for ip in records):
                yield direct(domain)
        except (ValueError, OSError):
            continue
    for ip in ips:
        yield direct(ip)


if __name__ == "__main__":
    try:
        choices = list(candidates(sys.argv[1] if len(sys.argv) > 1 else "", os.environ, addresses()))
    except ValueError as error:
        sys.exit(str(error))
    if not choices:
        sys.exit("No public endpoint found. Enable public IPv4 or point the provider HTTPS/WebSocket "
                 "proxy at the private backend and supply WUT_PUBLIC_HTTPS_URL.")
    for choice in choices:
        print(*choice)
