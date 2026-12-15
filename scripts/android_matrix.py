"""Select only the development matrices on same-repository draft PRs."""
import json
import os
from pathlib import Path

from android_regression import GROUPS as OLDER_GROUPS
from android_versions import GROUPS, UPGRADES
from merge_evidence import REPO


def draft_android(kind, event, channel):
    pr = event.get("pull_request") or {}
    return (kind == "pull_request" and channel == "smoke" and pr.get("draft") is True
            and pr["base"]["ref"] == "main"
            and pr["head"]["repo"]["full_name"] == pr["base"]["repo"]["full_name"] == REPO)


def matrices(development, qualify):
    lanes = [] if development else ["canonical"]
    if development or qualify:
        lanes.extend([*GROUPS, *UPGRADES])
    return {"development": development, "lanes": lanes, "api35": list(OLDER_GROUPS) if development else ["all"]}


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    development = draft_android(os.environ["GITHUB_EVENT_NAME"], event, os.environ["ENDURANCE"])
    for key, value in matrices(development, os.environ["QUALIFY_SHARDS"] == "true").items():
        print(key + "=" + json.dumps(value))
