import { NativeModule, requireNativeModule } from "expo";

declare class NativeUtilsModule extends NativeModule {
  bundleId: string;
  isSystemDarkMode: boolean;
  launchAppViaIntent(): void;
  saveBundledAssetToURI(assetName: string, toUri: string): Promise<void>;
  getFontName(fontUri: string): Promise<string>;
  syncRequest(
    address: string,
    fingerprint: string,
    token: string,
    method: string,
    path: string,
    body: string,
  ): Promise<string>;
  syncDiscover(): Promise<string>;
  syncInspect(
    uri: string,
    size: number,
    mtime: number,
    hash: string,
  ): Promise<{
    filename: string;
    size: number;
    mtime: number;
    hash: string;
  } | null>;
  syncUpload(
    address: string,
    fingerprint: string,
    token: string,
    hash: string,
    size: number,
    uri: string,
  ): Promise<void>;
  syncPrepareArtwork(rows: string): Promise<string>;
  syncFinishArtwork(): Promise<void>;
  syncAllowCoverFolder(): Promise<boolean>;
  syncUploadArtwork(
    address: string,
    fingerprint: string,
    token: string,
    hash: string,
    uri: string,
    size: number,
  ): Promise<void>;
  syncDownload(
    address: string,
    fingerprint: string,
    token: string,
    hash: string,
    filename: string,
    size: number,
  ): Promise<string>;
  syncSavePeer(value: string): Promise<void>;
  syncLoadPeer(): Promise<string>;
  syncScanCode(): Promise<string>;
  syncDelete(uri: string, hash: string): Promise<boolean>;
}

const nativeModule = requireNativeModule<NativeUtilsModule>("NativeUtils");

export const bundleId = nativeModule.bundleId;

export const isSystemDarkMode = nativeModule.isSystemDarkMode;

export function launchAppViaIntent() {
  return nativeModule.launchAppViaIntent();
}

/**
 * Save asset obtained via `require()` to specified URI.
 * - **Note:** Only works in release build.
 */
export async function saveBundledAssetToURI(assetName: string, toUri: string) {
  if (__DEV__) return;
  return nativeModule.saveBundledAssetToURI(assetName, toUri);
}

/** Returns "true" name of a font from a font file. */
export function getFontName(fontUri: string) {
  return nativeModule.getFontName(fontUri);
}

export const nativeMusicSync = {
  request: nativeModule.syncRequest.bind(nativeModule),
  discover: nativeModule.syncDiscover.bind(nativeModule),
  inspect: nativeModule.syncInspect.bind(nativeModule),
  upload: nativeModule.syncUpload.bind(nativeModule),
  prepareArtwork: nativeModule.syncPrepareArtwork.bind(nativeModule),
  finishArtwork: nativeModule.syncFinishArtwork.bind(nativeModule),
  allowCoverFolder: nativeModule.syncAllowCoverFolder.bind(nativeModule),
  uploadArtwork: nativeModule.syncUploadArtwork.bind(nativeModule),
  download: nativeModule.syncDownload.bind(nativeModule),
  savePeer: nativeModule.syncSavePeer.bind(nativeModule),
  loadPeer: nativeModule.syncLoadPeer.bind(nativeModule),
  scanCode: nativeModule.syncScanCode.bind(nativeModule),
  delete: nativeModule.syncDelete.bind(nativeModule),
};
