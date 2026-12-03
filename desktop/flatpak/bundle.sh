#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
app_id=io.github.snooped_xl.NothingMusic
output_dir=$(realpath -m "${1:-release}")
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$output_dir" "$stage/app/files"/{bin,lib,share/applications,share/metainfo,share/icons/hicolor/256x256/apps,share/licenses}
npm run build
electron_payload=${ELECTRON_PAYLOAD:-node_modules/electron/dist}
if [[ ! -x "$electron_payload/electron" ]]; then
  ./node_modules/.bin/install-electron
fi
cp -a "$electron_payload" "$stage/app/files/lib/nothing-music"
payload="$stage/app/files/lib/nothing-music/resources/app"
mkdir -p "$payload"
cp -r dist package.json package-lock.json "$payload"
rm -f "$payload/dist/"*.test.cjs
npm ci --prefix "$payload" --omit=dev --no-audit --no-fund
zypak_source=${ZYPAK_SOURCE:-"$stage/zypak"}
zypak_revision=693a71c5ffa80ec9c9ce2ae03b1ccc493c698e53
if [[ ! -d "$zypak_source/.git" ]]; then
  git clone --quiet https://github.com/refi64/zypak.git "$zypak_source"
  git -C "$zypak_source" checkout --quiet "$zypak_revision"
fi
test "$(git -C "$zypak_source" rev-parse HEAD)" = "$zypak_revision"
git -C "$zypak_source" submodule update --init --recursive
make -C "$zypak_source" SHELL=bash -j"${BUILD_JOBS:-4}" install FLATPAK_DEST="$stage/app/files"
cp "$zypak_source/LICENSE" "$stage/app/files/share/licenses/LICENSE.zypak"
rm -f "$stage/app/files/bin/zypak-wrapper"
mv "$stage/app/files/bin/zypak-wrapper.sh" "$stage/app/files/bin/zypak-wrapper"
cat > "$stage/app/files/bin/nothing-music" <<'START'
#!/bin/sh
export GTK_USE_PORTAL=1
exec /app/bin/zypak-wrapper /app/lib/nothing-music/electron /app/lib/nothing-music/resources/app "$@"
START
chmod 0755 "$stage/app/files/bin/nothing-music"
cp "flatpak/$app_id.desktop" "$stage/app/files/share/applications/"
cp "flatpak/$app_id.metainfo.xml" "$stage/app/files/share/metainfo/"
convert ../mobile/assets/light/icon.png -resize 256x256 "$stage/app/files/share/icons/hicolor/256x256/apps/$app_id.png"
cp ../LICENSE ../THIRD_PARTY.md "$stage/app/files/share/licenses/"
cat > "$stage/app/metadata" <<META
[Application]
name=$app_id
runtime=org.freedesktop.Platform/x86_64/25.08
sdk=org.freedesktop.Sdk/x86_64/25.08
command=nothing-music

[Context]
shared=network;ipc;
sockets=x11;wayland;pulseaudio;
devices=dri;
filesystems=xdg-music;

[Session Bus Policy]
org.kde.StatusNotifierWatcher=talk
org.freedesktop.StatusNotifierWatcher=talk
org.mpris.MediaPlayer2.chromium.*=own
META
flatpak build-finish --command=nothing-music "$stage/app"
flatpak build-export --no-update-summary --disable-sandbox --arch=x86_64 "$stage/repo" "$stage/app" stable
flatpak build-bundle --arch=x86_64 --runtime-repo=https://flathub.org/repo/flathub.flatpakrepo \
  "$stage/repo" "$output_dir/Nothing-Music-linux-x86_64.flatpak" "$app_id" stable
