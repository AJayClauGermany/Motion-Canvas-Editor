# Releases and updates

Every push to `main` builds the desktop app for six platforms and publishes it
as one rolling GitHub release, tag **`canary`**. Installed apps update from it.

```
push to main ─▶ check (types, tests) ─┐
             ─▶ build × 6 ─▶ start it ─┴─▶ publish: replace the files of
                                          release `canary`, move the tag
                                                │
installed app ◀── checks at launch and every 4 h ┘
```

| Piece | Where |
|---|---|
| Workflow | `.github/workflows/release.yml` |
| Starts each packaged app and waits for a rendered scene | `tools/release/smoke.ts` |
| Uploads the files, moves the tag, writes the release notes | `tools/release/publish.sh` |
| Version, update address, macOS signature | `electrobun.config.ts`, from the environment |
| Update logic in the app, and its messages to the page | `shell/updates.ts`, `src/update-protocol.ts` |
| The chip next to the app's name | `src/editor/UpdateChip.tsx` |

## What happens when

- **All or nothing.** If the tests or any platform fail, nothing is published
  and the previous build stays up.
- **Several pushes in a row** queue; only the newest waiting one is built.
- **Pushes that only touch docs** outside the app are skipped (`paths-ignore`).
- **Pull requests** that touch the packaging build and start the app on every
  platform, but publish nothing.
- **Version**: `0.0.1-canary.<run number>`.
- **By hand**: Actions → Release → Run workflow, on `main`.
- **Rolling back**: open an older run and choose "Re-run all jobs". The app
  compares builds, not version numbers, so installed copies are offered the
  older build. Revert on `main` too, or the next push brings the problem back.

## Updating in the app

The app never downloads or restarts by itself. The chip next to its name shows
the version; a click checks for a newer one. When there is one it reads
**Update available**, a click downloads it, and **Restart to update** installs
it. Scenes and settings are kept. If installing fails, Electrobun puts the old
version back.

Usually only a small patch from the installed build is downloaded; the full
bundle (about 50 MB) is the fallback. The release keeps the newest 20 patches
per platform.

Local builds have no `MCE_RELEASE_BASE_URL`, so they never look for updates.

## Why a rolling prerelease on the `canary` channel

- A fixed tag gives a fixed address (`…/releases/download/canary/`), which is
  all Electrobun's updater needs. GitHub's `/releases/latest` skips
  prereleases, so it stays free for numbered releases later.
- Electrobun installs `canary` and `stable` builds side by side with separate
  data. When numbered releases come, they can use `--env=stable` without
  moving anyone who follows `main`. The other side of that: scenes do not
  carry over from one to the other.

## Not signed yet

macOS builds carry an ad-hoc signature and Windows builds none, so both systems
warn on the first launch (the release notes say what to click). Removing the
warnings needs an Apple Developer ID and a Windows signing certificate, plus:
import the Apple certificate into the runner's keychain, set
`ELECTROBUN_DEVELOPER_ID` to its name, enable `build.mac.notarize`, and
configure `build.win.signing`. See Electrobun's code signing guide.

## Trying the update flow locally

An update server is just a folder. Plain HTTP works on `127.0.0.1` only.

```bash
export MCE_RELEASE_BASE_URL=http://127.0.0.1:47900
MCE_VERSION=0.0.1-canary.1 bun run shell:canary   # install this one, copy artifacts/desktop/ to a served folder
MCE_VERSION=0.0.1-canary.2 bun run shell:canary   # then copy this one over it
```

Verified this way on Linux x64 (2026-12-31, Electrobun 2.0.8): install, update
through a patch, update through the full bundle, and `localStorage` kept. The
swap itself has not been tried on macOS or Windows; CI only installs and starts
the app there.
