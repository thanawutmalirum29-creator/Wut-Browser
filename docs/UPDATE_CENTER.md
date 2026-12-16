# Wut Update Center

Open Settings and find **Wut Update Center**. Finish games and save site data before installing any native binary. A tab checkpoint preserves navigation and profile bindings. It cannot preserve a running game process.

## Android

Android 0.4.2 (18) uses the five published 0.4.1 (17) APKs as exact patch bases. Android 0.4.0 can bootstrap the latest version through Settings → Wut Update Center using the full matching ABI ZIP or universal APK once. Keep the main app installed. Earlier Lab builds have separate storage and signing identities.

From 0.4.1 the client requests only the latest Stable release. It checks a bounded RSA-signed android-delta.json against the embedded public key and GitHub digest. Version, code, device ABI and SHA-256 of the installed sourceDir must match. Only patches smaller than the selected full download qualify. A skipped version, changed APK, absent base or unavailable patch requires explicit full-download confirmation. No full download runs in the background.

The generator in scripts/apk_delta.py compares the pinned universal and four ABI baselines with their corresponding newly signed APKs. Gzip streams start with WUTD0001. A positive signed big-endian 32-bit length copies from the following nonnegative 32-bit offset, a negative length introduces literal bytes. Zero is invalid. The app streams into a new private file with a 150 MiB output cap, bounded command count, exact EOF and SHA-256. Android checks the rebuilt package, signer and increasing version code. No code is loaded from the patch. The release gate reconstructs all five signed files before publication. Update the previous ZIP hashes along with the version pair for each release.

Background checks default to off. After an opted-in check finds a newer Stable version, an in-app notice opens the update panel on request. It waits while gaming or in full screen. When enabled Android schedules a periodic idle job, normally twice per day, with battery and network constraints. Optional background downloads default to unmetered Wi-Fi. The scheduler can defer a run. A manual download uses the current network. The app keeps partial data in private cache and can resume if Android retains the file. A changed digest starts a separate download. Only the system package installer can finish an update.

The Android handoff flushes session state and cookies, then makes a separately authenticated encrypted session mirror. Each subsequent session write invalidates the prior mirror before committing. A failed authenticated read can use the last valid mirror. Invalid schemas and unresolved profile cleanup still fail closed. Android blocks native downgrade. Use a newer signed fix if a native update has an issue.

## Windows, Linux and Web

Desktop verifies the pinned certificate, signed receipt, asset name, release version, size and SHA-256. The installer stays in a private staging directory across restarts. Check and download again to resume or reuse verified bytes. Only the primary trusted shell can request a native confirmation. Windows Setup or the registered Linux package handler completes the installation. For Portable and AppImage, close the current app and open the new copy from the displayed folder. The original executable stays in place.

The desktop tab list has a local backup for installer handoff, invalidated on the next save. Web keeps the running worker while staging the next verified shell. Retry reuses intact files for that build. Restart from the update prompt when ready. Optional periodic checks on desktop and web run with the launcher open, outside full screen and with no open panes. The browser itself can also check for service worker changes.

## Signed data

Android and Desktop read the Stable release receipt. The production web deployment verifies and serves its matching receipt. Self-hosted Web users can place the release asset wut-update.json next to index.html. Each client verifies the RSA signature before using the numeric diagnostic fields. Revision 1 changes high latency, low FPS and high host load thresholds. It supplies no plugin code. Restore switches to the previous verified receipt or built-in values. New sessions pick up changes without disrupting the current one.

## Direct Host

On a Linux x64 Direct Host with Docker Compose, systemd, Python 3, curl and OpenSSL, first upgrade an older installation with the regular wut update command. Use a private terminal and compare the local fingerprint with the paired client.

    wut devices
    wut allow-updates DEVICE

This authorizes one paired WUT1 device. Open the Cloud machine list, select Update Cloud Host, then confirm. Refresh to see pending, current, installed, restored or failed. Only an idle host accepts a request. A local systemd timer checks requests, verifies the Stable release receipt and image, preserves the volume and previous image, and tests the replacement. Interrupted switches have a local recovery record. Existing Caddy and the host volume remain under operator control. For a failed update check wut status and the wut-update.service journal. Revoke this permission locally with wut deny-updates. Revoking a pairing also invalidates that device's pending request. WUT2 phone and desktop hosts receive their native app update.
