# Private Windows desktop channels

Use a private Windows build host on the reviewed commit. Run one packaging command per clean build and record the source SHA, full version and installer SHA-256. Replace the example base version with the release version and increase the positive serial for each new build of that channel.

```sh
vp run dist:desktop:win:x64 --build-version 0.1.16-private-stable.1 --keep-stage --output-dir "$RUNNER_TEMP/t3-windows-qualification"
vp run dist:desktop:win:x64 --build-version 0.1.16-private-beta.1 --keep-stage --output-dir "$RUNNER_TEMP/t3-windows-qualification"
```

| Windows identity                 | Stable                    | Beta                           |
| -------------------------------- | ------------------------- | ------------------------------ |
| Executable                       | T3 Code (Stable).exe      | T3 Code (Beta).exe             |
| App ID                           | com.intheta.t3code.stable | com.t3tools.t3code             |
| Electron profile under %APPDATA% | t3code-stable/t3code-v2   | t3code-v2                      |
| Native home                      | ~/.t3-stable              | ~/.t3 or existing T3CODE_HOME  |
| First backend port               | 4773                      | 3773 or configured T3CODE_PORT |
| Sign-in links                    | t3code-stable://          | t3code://                      |
| Delivery/Fleet bridge            | Disabled                  | Existing T3Omni launcher       |

Stable installs separately. Install its verified NSIS executable directly and launch it from its own Start menu shortcut. Keep Install-T3Omni.ps1 and Start-T3Omni.ps1 for Beta alone. A private Beta install upgrades the existing Beta in place. Leave the existing install untouched when qualifying Stable alone. Both private versions require a matching manually verified installer for upgrades or rollback. A plain version retains upstream packaging and update behavior.

## Windows acceptance

1. Record the current Beta version, profile, sign-in state and launcher configuration. Keep its previous installer and a consistent backup before upgrading Beta.
2. Install Stable. Open both applications and check both shortcuts, process paths, loopback ports and profile directories. Confirm Stable starts fresh and cannot use Beta's sidecar port. Check that Beta still has its original conversations and detects its existing sidecar.
3. Sign in separately. Check each protocol handler targets the correct executable. Verify the identity provider accepts the Stable redirect before relying on browser sign-in. Check for updates must stay disabled in each private build.
4. Restart each independently. Verify uninstalling Stable on a test machine leaves Beta usable with its launcher and data intact. Restore only the matching channel's backup if a rollback requires an older data format.

This scope covers the native Windows backend. External provider CLIs, working directories, WSL distributions and explicitly paired remote servers can still share resources. Keep WSL disabled and use separate project checkouts and provider profiles when testing concurrent writes.
