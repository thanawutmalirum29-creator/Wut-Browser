"""Append measured gate evidence to the reviewed release notes."""
import json
import os
from pathlib import Path

from android_versions import BASELINE_CODE, BASELINE_VERSION, CODE, NEXT_CODE, VERSION
from cloud_evidence import require_release_measurements
from merge_evidence import REPO, check


def render(ci, continuity, result):
    check(ci['releaseChannel'] == os.environ['RELEASE_CHANNEL'] and ci['source'] == os.environ['GITHUB_SHA'],
          'Wrong CI source or release channel')
    check(result['status'] == 'passed' and result['selectedFixtureTabRestored'] is True
          and result['uninstallOrDataClearBetweenVersions'] is False, 'Missing production upgrade proof')
    for phase, role in (('before', 'baseline'), ('after', 'candidate')):
        check(result[phase + 'VersionCode'] == continuity[role]['versionCode']
              and result[role + 'ApkSha256'] == continuity[role]['sha256'], 'Upgrade used a different APK')
    suite = ci['fullSuite']
    profiles = ci['independentProfiles']
    older = ci['api35Regression']
    check(ci['sameSourceUpgrade'] == f'passed_code_{CODE}_to_{NEXT_CODE}'
          and ci['actualSourceMigration'] == f'passed_code_{BASELINE_CODE}_to_{CODE}'
          and profiles['profileUpgrade'] == f'passed_code_{CODE}_to_{NEXT_CODE}_eight_profiles'
          and profiles['status'] == older['status'] == 'passed', 'Incomplete upgrade and regression evidence')
    for lane in (ci, older):
        check(lane['gamingControls']['status'] == lane['adaptiveControls']['status'] == 'passed',
              'Incomplete gaming or adaptive controls')
    require_release_measurements(ci)
    source_url = f"https://github.com/{REPO}/commit/{ci['source']}"
    evidence = [
        '## Release validation evidence', '',
        f"- Release commit [`{ci['source']}`]({source_url}) used main run {ci['mainRunId']}. "
        f"The tested commit was `{ci['testedSource']}`, tree `{ci['tree']}`.",
        f"- [CI run {ci['runId']}]({ci['runUrl']}) recorded {suite['tests']} controlled Android tests. "
        f"{suite['passed']} passed, {suite['skipped']} skipped, {suite['failed']} failed. "
        f"All {len(ci['requiredNetworkScenarios'])} required network scenarios passed without skips.",
        f'- The same-source debug upgrade from code {CODE} to {NEXT_CODE} and migration from published source '
        f'code {BASELINE_CODE} to {CODE} passed. They covered cookies, localStorage, IndexedDB, CacheStorage '
        'and encrypted app metadata.',
        '- Session tests covered shared and independent groups of 2, 4 and 8 tabs, five persistent stores '
        'including service-worker data, synthetic login/logout, opener-profile popup sharing and split panes.',
        '- Both API 35 and API 37 verified window.opener/postMessage, window.close, Android Back and return '
        'controls on owned HTTPS pages. A controlled redirect tested external handoff without a Google login '
        'or external-browser cookie transfer. Both lanes exercised fullscreen settings, Activity restoration '
        'and one-tap opening above the resource recommendation. The 65-tab metadata check measured restoration of profile mappings only.',
        f'- Eight independent profiles passed the code {CODE} seed, fresh-process preflight and same-source '
        f'code {NEXT_CODE} install-r. Checks covered retained profiles, pending deletion, an unregistered native '
        'profile, scoped profile clearing across Activity recreation and Thai and English controls.',
        f"- The API 35 regression suite ran {older['summary']['tests']} tests. {older['summary']['passed']} passed "
        f"and {older['summary']['skipped']} were skipped. Scoped native operations {older['profileOperations']['status']}.",
        f"- Production install-r from v{BASELINE_VERSION} (code {BASELINE_CODE}) to v{VERSION} (code {CODE}) passed "
        f"on the Android API {result['androidApi']} emulator. The selected fixture tab and all four storage markers "
        "survived a baseline process restart and the upgrade.",
        f"- The fixture settled for {result['seedSettleSeconds']} seconds in the foreground and "
        f"{result['backgroundSettleSeconds']} seconds in the background before preflight. "
        "These checks cover settled synthetic data. Gameplay and immediate power loss remain unverified.",
        f"- Candidate APK SHA-256 is `{continuity['candidate']['sha256']}`.",
        f"- Published baseline APK SHA-256 is `{continuity['baseline']['sha256']}`.",
        f"- Both APKs use certificate SHA-256 `{continuity['candidate']['signerSha256']}`.",
    ]
    for platform, receipt in ci['desktop'].items():
        checks = receipt.get('reusedChecks', receipt['checks'])
        evidence.append(f"- Desktop {platform} passed {checks['tests']} Node tests and verified native tabs, "
                        f"vault recovery, host failover and {len(receipt['checks']['installers'])} main installer launches.")
    evidence.append(f"- CI verified Cloud Host image `{ci['container']['image']}` on an isolated Docker network. "
                    f"The loopback TURN test recorded {ci['cloudHost']['loopbackFrames']} frames.")
    evidence += ['', '### Cloud Play measurements on Chromium with owned loopback servers', '',
                 '| Streams | Timed test | Measured seconds | Total decoded frames |',
                 '| --- | --- | --- | --- |']
    for run in sorted(ci['cloudPlay'], key=lambda row: (row['streams'], row['minutes'])):
        label = str(run['minutes']) + ' min' if run['minutes'] else 'Smoke'
        frames = sum(item['frames'] for item in run['totals'])
        evidence.append(f"| {run['streams']} | {label} | {run['durationMs']/1000:.3f} | {frames} |")
    evidence += ['', 'The attached evidence includes raw device reports, English and Thai UI captures, unit and '
                 'lint results, upgrade screenshots and UI hierarchies.',
                 '', f"<!-- Wut {os.environ['GITHUB_RUN_ID']} {ci['source']} {ci['releaseChannel']} -->"]
    return '\n'.join(evidence)


if __name__ == '__main__':
    notes = Path('docs/RELEASE_NOTES.md').read_text().rstrip()
    check(notes.splitlines() and f'v{VERSION}' in notes.splitlines()[0], 'Release notes have the wrong version')
    dist = Path('distribution')
    from apk_delta import MANIFEST, VARIANTS, filename
    import base64
    receipt = json.loads((dist / MANIFEST).read_text())
    plan = json.loads(base64.b64decode(receipt["payload"], validate=True))
    check(plan["version"] == VERSION and plan["baseVersion"] == BASELINE_VERSION and
          [entry["abi"] for entry in plan["entries"]] == list(VARIANTS), "Wrong delta inventory")
    notes += "\n\n## Android downloads (bytes)\n\n| APK | Full download | Patch |\n| --- | ---: | ---: |"
    for entry in plan["entries"]:
        abi = entry["abi"]
        suffix = ".apk" if abi == "universal" else f"-{abi}.apk.zip"
        full = (dist / f"wut-browser-{VERSION}{suffix}").stat().st_size
        patch = (dist / filename(abi)).stat().st_size
        check(patch == entry["patchSize"], "Unexpected delta size")
        notes += f"\n| {abi} | {full:,} | {patch:,} |"
    notes += (f"\n\nPatches require an exact match to the corresponding signed v{BASELINE_VERSION} APK. "
              "Use the complete package for other versions or builds.")
    ci = json.loads((dist / 'ci-evidence.json').read_text())
    continuity = json.loads((dist / 'version-and-signer-continuity.json').read_text())
    if os.environ.get("WUT_PACKAGE_068") == "yes":
        from package_only import source
        check(source()["source"] == ci["source"] and ci["mode"] == "packaging_only"
              and ci["tests"] == ci["signedUpgrade"] == ci["cloudEndurance"] == "not_run" and continuity["status"] == "verified",
              "Wrong packaging report")
        report = (f"## Build and signing\n\n"
                  f"This packaging-only release skipped app tests, timed Cloud Play and the signed upgrade test. PR #64 source 0d48b60f84d20d5b7dad10db2f16753458e7ff1c: Web CI, projection, Android build/lint/unit and API 35 regression passed. Canonical device suite: 70 passed, 8 skipped, 1 failed (existing split-pane button test). Owner requested proceeding to signing. Physical Redfinger full display is not yet verified. Package hashes and the signing identity were verified. "
                  f"[Source](https://github.com/{REPO}/commit/{ci['source']}) · "
                  f"[Packages](https://github.com/{REPO}/actions/runs/{ci['mainRunId']})\n\n"
                  f"APK SHA-256 `{continuity['candidate']['sha256']}`\n\n"
                  f"Signing certificate SHA-256 `{continuity['candidate']['signerSha256']}`")
    else:
        proof = json.loads(Path('evidence/signed-upgrade/result.json').read_text())
        report = render(ci, continuity, proof)
        (dist / 'signed-upgrade.json').write_text(json.dumps(proof, indent=2) + '\n')
    (dist / 'RELEASE_NOTES.md').write_text(notes + '\n\n' + report + '\n')
