// SPDX-License-Identifier: AGPL-3.0-only
import { Directory, File, Paths } from "expo-file-system";
import { nativeMusicSync } from "@missingcore/native-utils";

// Installed versions saved local audio here. Keep these existing tracks discoverable.
const downloadDirectory = new Directory(Paths.document, "YouTubeMusic");
const downloadId = (videoId: string) => `youtube:${videoId}`;
const savedSuffix = /\[yt-([\w-]{11})\]\.(?:webm|m4a|ogg|opus)$/i;

function fileForRawUri(raw: string) {
  return new File(
    raw
      .split("/")
      .map((s, i) => (i > 2 ? encodeURIComponent(s) : s))
      .join("/"),
  );
}

function rawUri(file: File) {
  return decodeURIComponent(file.uri);
}

export function managedTrackIds() {
  if (!downloadDirectory.exists) return [];
  return downloadDirectory.list().flatMap((file) => {
    if (!(file instanceof File)) return [];
    const id = savedSuffix.exec(rawUri(file))?.[1];
    return id && file.size > 0 ? [downloadId(id)] : [];
  });
}

/** Called only after the existing two-device permanent-deletion approval. */
export async function deleteManagedCopy(
  localId: string,
  uri: string,
  hash: string,
) {
  if (!localId.startsWith("youtube:")) return nativeMusicSync.delete(uri, hash);
  const file = fileForRawUri(uri);
  if (
    file.parentDirectory.uri.replace(/\/$/, "") !==
    downloadDirectory.uri.replace(/\/$/, "")
  )
    return nativeMusicSync.delete(uri, hash);
  if (!file.exists) return true;
  const info = await nativeMusicSync.inspect(uri, 0, 0, "");
  if (info?.hash !== hash)
    throw new Error("The downloaded song changed. Sync again.");
  file.delete();
  return true;
}
