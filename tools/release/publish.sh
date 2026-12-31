#!/usr/bin/env bash
# Replaces the files of the rolling release (tag `canary`) with a new build and
# moves the tag to its commit. Run by .github/workflows/release.yml.
#   GH_REPO=owner/name GITHUB_SHA=... MCE_VERSION=... GH_TOKEN=... \
#     tools/release/publish.sh <folder with every platform's artifacts>
set -euo pipefail

dir="$1"
tag=canary
keep_patches=20 # per platform; an older install downloads the full build instead
url="https://github.com/$GH_REPO"

platforms=(
  "macos-arm64|macOS (Apple Silicon)"
  "macos-x64|macOS (Intel)"
  "win-x64|Windows (x64)"
  "win-arm64|Windows (ARM)"
  "linux-x64|Linux (x64)"
  "linux-arm64|Linux (ARM)"
)

# Check everything before touching the release: no platform may be missing.
shopt -s nullglob
manifests=("$dir"/*-update.json)
rest=()
for file in "$dir"/*; do [[ $file == *-update.json ]] || rest+=("$file"); done
rows=""
for entry in "${platforms[@]}"; do
  target="${entry%%|*}"
  installer=("$dir/canary-$target-"*.dmg "$dir/canary-$target-"*Setup*)
  if [[ ! -f "$dir/canary-$target-update.json" || ${#installer[@]} -ne 1 ]]; then
    echo "publish: expected one installer and an update.json for $target in $dir" >&2
    exit 1
  fi
  file="$(basename "${installer[0]}")"
  rows+="| ${entry#*|} | [$file]($url/releases/download/$tag/$file) |"$'\n'
done

notes="$(mktemp)"
cat > "$notes" <<NOTES
The newest build of \`main\`, replaced on every push. Version **$MCE_VERSION**, built from $GITHUB_SHA.

| Platform | Download |
|---|---|
$rows
**First launch.** The app is not signed with a paid certificate yet, so the system asks once:

- **macOS**: open the disk image, drag the app to Applications and open it. When macOS blocks it, go to System Settings → Privacy & Security and click **Open Anyway**.
- **Windows**: unzip everything, then run Setup; the app opens when you close the "Installation complete" window. If SmartScreen appears, click **More info → Run anyway**.
- **Linux**: unpack and run \`./installer\`. It needs WebKitGTK 4.1 (Debian/Ubuntu: \`sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1\`).

After that the app finds new builds by itself: click **Update available** next to its name, then **Restart to update**.

The \`.tar.zst\`, \`.patch\` and \`.json\` files below belong to the updater; you do not need them.
NOTES

if ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --prerelease --target "$GITHUB_SHA" --title "Latest build" --notes "First build in progress."
fi

# Installed apps read update.json first, so it goes last: until then they still
# see the previous version. One that is caught in between fails its checksum
# and can simply retry.
gh release upload "$tag" "${rest[@]}" --clobber
gh release upload "$tag" "${manifests[@]}" --clobber

gh api --silent -X PATCH "repos/$GH_REPO/git/refs/tags/$tag" -f sha="$GITHUB_SHA" -F force=true
gh release edit "$tag" --prerelease --title "Latest build ($MCE_VERSION)" --notes-file "$notes"

# Each build adds one patch per platform, and a release holds 1000 files.
for entry in "${platforms[@]}"; do
  target="${entry%%|*}"
  gh release view "$tag" --json assets --jq \
    "[.assets[] | select(.name | startswith(\"canary-$target-\") and endswith(\".patch\"))] | sort_by(.createdAt) | reverse | .[$keep_patches:][].name" |
    while read -r name; do gh release delete-asset "$tag" "$name" --yes; done
done
