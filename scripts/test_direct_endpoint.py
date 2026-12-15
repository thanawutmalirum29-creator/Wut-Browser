"""No real provider metadata queries, DNS requests or provisioned endpoints."""
import unittest
from cloud.deploy.direct_endpoint import candidates, hostname


def detect(env=None, local=(), responses=None, records=(), name="localhost"):
    def read(path, headers, method="GET"):
        if path.startswith("/latest/meta-data/"):
            assert headers["X-aws-ec2-metadata-token"] == "temporary"
        if path.endswith("/api/token"):
            assert method == "PUT"
        if path.startswith("/computeMetadata/"):
            assert headers == {"Metadata-Flavor": "Google"}
        if path.startswith("/metadata/"):
            assert headers == {"Metadata": "true"}
        return next((v for k, v in (responses or {}).items() if k in path), "")

    return list(candidates("", env or {}, local, read, lambda _: set(records), lambda: name))


class DirectEndpoint(unittest.TestCase):
    def test_aws_name_with_ip_fallback_and_mixed_dns(self):
        metadata = {"/api/token": "temporary", "public-hostname": "node.example.org", "public-ipv4": "8.8.8.8"}
        self.assertEqual(detect(responses=metadata, records=["8.8.8.8"]),
                         [("dns", "node.example.org", "-", "-"), ("ip", "8.8.8.8", "-", "-")])
        for records in (["1.1.1.1"], ["8.8.8.8", "1.1.1.1"], ["8.8.8.8", "127.0.0.1"]):
            self.assertEqual(detect(responses=metadata, records=records), [("ip", "8.8.8.8", "-", "-")])

    def test_public_address_without_custom_dns(self):
        for path in ("external-ip", "publicIpAddress"):
            self.assertEqual(detect(responses={path: "1.1.1.1"}), [("ip", "1.1.1.1", "-", "-")])
        self.assertEqual(detect(local=["10.0.0.8", "1.1.1.1"]), [("ip", "1.1.1.1", "-", "-")])
        self.assertFalse(detect(local=["192.168.1.8", "100.64.0.1", "168.63.129.16"]))

    def test_managed_proxy_requires_private_upstream(self):
        self.assertEqual(detect({"RUNPOD_POD_ID": "abc123"}, ["172.18.0.2"]),
                         [("proxy", "abc123-8080.proxy.runpod.net", "172.18.0.2", "8080")])
        proxy = {"WUT_PUBLIC_HTTPS_URL": "https://pod.example.org/"}
        self.assertEqual(detect(proxy), [("proxy", "pod.example.org", "127.0.0.1", "8080")])
        for bind in ["0.0.0.0", "1.1.1.1", "10.1.2.3"]:
            with self.assertRaises(ValueError):
                detect(dict(proxy, WUT_PROXY_BIND=bind))

    def test_operator_configuration_and_invalid_endpoints(self):
        self.assertEqual(hostname("https://Game.example.org/"), "game.example.org")
        for value in ("127.0.0.1", "172.16.0.1", "169.254.169.254", "168.63.129.16", "224.0.0.1",
                      "192.0.2.56", "host.local", "x.invalid", "host.com:90", "http://abc.com",
                      "http://name@abc.com", "https://abc.com/path", "abc.com\nexample.com"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                hostname(value)
