"""Generate the separate CC BY-SA data file from a reviewed EasyList download."""
import re
import sys
from pathlib import Path

def generate(source):
    version = re.search(r"^! Version: (\d+)$", source, re.M)[1]
    commit = re.search(r"^! Commit: ([a-f0-9]{40})$", source, re.M)[1]
    # Only unconditional hostname rules. Never promote URL, cosmetic or
    # context-specific filters to blanket host bans. Do not import code.
    hosts = {s.lower() for s in re.findall(r"^\|\|((?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,})\^$", source, re.M)}
    if len(hosts) < 10000:
        raise ValueError("Unexpected list format")
    return f"""# EasyList by EasyList authors, https://easylist.to/easylist/easylist.txt
# Version {version}, upstream commit {commit}
# Modified for Wut Browser: unconditional hostname rules only, normalized and sorted.
# Data licensed under CC BY-SA 3.0 https://creativecommons.org/licenses/by-sa/3.0/
""" + "".join(host + "\n" for host in sorted(hosts))

if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "app/src/main/assets/ad-domains.txt"
    output.write_bytes(generate(Path(sys.argv[1]).read_text(encoding="utf-8")).encode("ascii"))
