# Nothing Music builds

Nothing Music is based on MissingCore Music. Connect the Linux desktop and Android phone to the same network, generate a QR code in the desktop Sync tab, and scan it from **Settings → Library Sync** on Android. You can also paste the code. Keep the Android Sync screen open if you start the transfer from the desktop.

Both devices exchange their indexed libraries. On the desktop, use **Add music folder** to include the folders you want. Android uses the app’s existing music scan settings. A first sync can take time while both devices hash their audio. Sync needs Android 10 or later to save downloaded tracks through MediaStore.

## Linux x86-64 Flatpak

Install the 1.1.11 release from the folder containing the downloaded file with `flatpak install --user --or-update ./Nothing-Music-1.1.11-linux-x86_64.flatpak`. The bundle uses the Freedesktop 25.08 runtime from Flathub. The app requests local-network access for syncing and access to the desktop Music directory. Files outside it are selected with the desktop folder picker.

For a local build, install Node.js 24+, Flatpak, ImageMagick, Git, GNU Make, C++ development tools and the systemd and D-Bus development headers. In `desktop`, run `npm ci`, `npm test`, and `npm run flatpak`. The single-file bundle is written in `desktop/release`.

### Desktop playback

Click the track in the mini-player to open Now Playing. Drag the vinyl or use the seekbar to jump in the track. Open the playback options for the equaliser, pitch, speed and ReplayGain. Effects are initially off. Use Settings → Appearance to select the artwork style, atmosphere, waveform, fonts or a theme from the Android app.

In **Settings → Appearance → Now Playing controls**, choose **Bottom** for a floating glass bar with the record centred above it. The speaker and volume slider are on the bottom bar. Click the speaker to mute or restore your previous level. With the slider focused, use the arrow keys for a small adjustment. **Right** is the default layout. The desktop remembers your choice.

Use a track’s menu for **Play next**, or Ctrl-click tracks to act on a selection. Reorder Upcoming by dragging a row or using its move buttons. Ctrl+F opens search. Use the sidebar button or Ctrl+B to switch between the full menu and the icon rail. The desktop remembers your choice. In narrow windows, the menu opens over the library and Escape closes it. The compact player stays above other windows. Settings also offers an optional system tray player for desktops with a tray host.

The Linux build uses the same sync protocol and package identity as the first desktop release. Desktop backups match audio by hash. Android v2 backup imports match local paths or unique filenames and report unrecognised tracks before applying the backup. Android Auto, Glyph hardware and Android widgets run on the phone.

### Playback colours and lyrics on Android and Linux

While local music plays, a gradient from the current cover continues through the player, navigation, menus and library in every theme. Softer borders separate these surfaces. Keyboard focus and selected controls stay distinct. Changing tracks blends the old cover colours into the new ones. Pausing fades the surfaces to black and leaves the controls readable. Resuming brings the colours back.

Open **Lyrics** in Now Playing to slide the record left and reveal the lyrics alongside it. Long verses wrap inside the scrollable column. Timestamped lyrics follow playback, and you can select a timestamped line to jump to it. Closing lyrics brings the record back.

### Vinyl backgrounds on Android and Linux

In **Settings → Appearance**, select **Vinyl** as the artwork style to open the background gallery. **No background** leaves the record on the plain player surface. **Atmosphere** uses the familiar blurred cover. The seventeen reactive backgrounds take their colours from the current track’s cover. When the track changes, the new sleeve supplies the colours. The movement follows the audio.

| Background | What you’ll see |
| --- | --- |
| Drift | The colours of the sleeve brighten and drift with the music. |
| Pulse | A circular bank of frequency bars rises from the edge of the record. |
| Halo | A luminous, uneven ring ripples around the vinyl. |
| Spectrum | Faint rear columns rise nearly to the top even during quiet passages. Bright front columns and peak markers follow the measured levels. |
| Dither | An ordered dot pattern resolves into light and shadow around the record. |
| Aurora | Folded curtains of colour change shape as the music plays. |
| Prism | Glass-like planes split the cover colours into beams behind the record. |
| Moiré | Two sets of fine lines overlap to create moving interference patterns. |
| Afterglow | Arcs in the sleeve colours trace long exposures around the record. |
| Caustics | Refracted light gathers into shifting pools and bright seams. |
| Eclipse | A narrow corona and a bright crescent follow the rim of the vinyl. |
| Parallax | Layers of mountain ridges drift past each other at different speeds. |
| Orrery | Small illuminated moons travel on tilted orbits around the record. |
| Risograph | Offset layers of ink and halftone dots form a moving print. |
| Loom | Bands of sleeve colour weave over and under one another. |
| Tessera | Facets of stained glass catch the light as the music plays. |
| Ripple Tank | Waves from separate sources cross and interfere. |

The record has three gradient rings that move through different cover colours, including when the background is off. The disc stays interactive. Your background choice is saved on each device. Switching to Vinyl Classic or another artwork style puts the reactive background away. With reduced motion enabled, each scene displays a still composition.

## Android APK

Build from `mobile` using the upstream Android toolchain. Set `CYPRESS_INSTALL_BINARY=0` before `pnpm install --frozen-lockfile` to skip a browser-testing dependency used upstream by the audio library.

The preview build is `./gradlew assembleRelease -PnothingMusicPreview -PreactNativeArchitectures=arm64-v8a` from `mobile/android`. The preview has its own Android package. An existing installation can export its playlist and metadata JSON from Settings and import it into the preview after its first scan. The upstream backup uses absolute music paths and covers only the data handled by its export screen.

For an in-place update, omit `nothingMusicPreview` and configure Gradle to sign with the exact key Android already trusts for the installed copy. The APK keeps the upstream application ID. A Google Play signing key and a GitHub release signing key can be different, and the public source does not contain either private key. The `Build Nothing Music` workflow accepts an opt-in in-place build with the `NOTHING_MUSIC_KEYSTORE_BASE64`, `NOTHING_MUSIC_KEYSTORE_PASSWORD`, `NOTHING_MUSIC_KEY_ALIAS`, and `NOTHING_MUSIC_KEY_PASSWORD` repository secrets.

## Music saved in earlier releases

Songs downloaded with the former YouTube Music tab remain in your local library. You can play, favourite and sync them with their existing artwork and playlists.

## Spotify

Open **Spotify** on either device. The public player starts with Today’s Top Hits. Choose Massive Drum & Bass or All New Rock, paste a Spotify share link, or select a shortcut saved in 1.1.10. Playback takes place in the Spotify widget inside Nothing Music. The widget decides which tracks can play and may offer short previews depending on the recording, region, session and support for protected audio.

### Connected accounts

A build configured by the publisher opens the system browser for Spotify authorisation and returns to the app. Use the Spotify tab to search songs, artists, albums and playlists, browse your library, view recent or top tracks, manage likes, add tracks to playlists and control the queue. Development-mode accounts can browse playlist contents where Spotify grants access, generally for playlists they own or collaborate on. Spotify controls which operations are available for the account and selected device.

Choose a device under **Playback output**. Android can control Spotify playing on the same phone or another available Spotify Connect device. To use the phone itself as a Connect device, start a listening session in the official Spotify app to make it available. On Linux, an existing Spotify Connect player can play through the PC speakers. The standard Flatpak lacks Widevine. Its optional browser audio receiver can also play through a supported browser on the same PC. Starting that receiver opens a separate tab once. Keep it open and use Nothing Music to select tracks, seek, queue or pause. Spotify Premium is required for full on-demand streaming through the playback APIs.

Saving a track to Liked Songs updates the connected Spotify account. Use **Lyrics from your library** to read lyrics stored with a matching local recording. It checks the title, artist and track length to distinguish mixes and live versions. This release has no Spotify lyric feed or Spotify file downloads. Local music and local favourites remain available for Library Sync independently of Spotify.

### Publisher configuration

Ordinary listeners only use their Spotify accounts. The publisher registers one application for Nothing Music, includes its **public Client ID** in both builds, and obtains approval for the intended audience. Set the repository Actions variable `SPOTIFY_CLIENT_ID`, or set `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` before bundling Android and desktop locally. PKCE uses a verifier generated on the device. Keep the client secret out of the app and build settings. Without a registered ID the public player works and publisher setup is optional.

Register `http://127.0.0.1/spotify/callback` for desktop. Spotify permits the desktop app to add an ephemeral port at sign-in. Register `io.github.snooped-xl.nothingmusic.spotify://oauth/callback` for Android. Development mode currently requires the app owner to have Premium and restricts a new app to five authorised users. General public account access requires separate Spotify approval. A product replicating Spotify’s core user experience also needs written permission. Review the publisher's privacy disclosures, account terms and product approval before enabling sign-in for the general public.

[Spotify quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) · [Spotify Developer Policy](https://developer.spotify.com/policy) · [Spotify Embed playback](https://developer.spotify.com/documentation/embeds/tutorials/troubleshooting)

## Sync and Trash

### Recover missing desktop covers

Desktop 1.1.3 can read embedded BMP covers in MP3s and the picture field used by WMA files. If a track has no picture of its own, the desktop can use artwork from another track on the same album by the same album artist. Restart the updated desktop app to pick up these fixes for music already on the PC.

Android 3.9.0-nothing.3 can also send cover images stored alongside tracks. Update both devices and open **Settings → Library Sync** on the phone. If the cover is a separate file such as `cover.jpg`, choose **Allow a cover folder** and select the folder containing the music and artwork. Tap **Sync library** with the desktop app open. The existing pairing works, and tracks already present on both devices can receive covers without another audio transfer.

### Trash

Use the track menu to set priority or move a song to Trash. Restore through Library Sync on the phone or Trash on desktop. Delete everywhere is queued until the next sync. Android can request permission to remove a file from shared storage. When a file has changed since confirmation, review the current version before deletion. Playlists and favourites use the sync catalogue while device file references stay local.
