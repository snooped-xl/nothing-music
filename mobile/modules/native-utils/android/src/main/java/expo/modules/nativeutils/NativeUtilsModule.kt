package expo.modules.nativeutils

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.nativeutils.font.getFontName
import expo.modules.nativeutils.media.AssetsOptions
import expo.modules.nativeutils.media.assets.getAssets
import android.app.Activity
import android.os.Build
import android.provider.MediaStore
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import expo.modules.kotlin.Promise
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.InputStream
import java.io.IOException
import java.io.OutputStream
import org.apache.commons.io.IOUtils

class NativeUtilsModule : Module() {
  private var deleteConfirmation: Promise? = null
  private var coverFolderPicker: Promise? = null
  private val sync: MusicSync
    get() = MusicSync(context ?: error("Android context is unavailable."))
  private val context: Context?
    get() = appContext.reactContext

  // Each module class must implement the definition function. The definition consists of components
  // that describes the module's functionality and behavior.
  // See https://docs.expo.dev/modules/module-api for more details about available components.
  override fun definition() = ModuleDefinition {
    // Sets the name of the module that JavaScript code will use to refer to the module. Takes a string as an argument.
    // Can be inferred from module's class name, but it's recommended to set it explicitly for clarity.
    // The module will be accessible from `requireNativeModule('NativeUtils')` in JavaScript.
    Name("NativeUtils")

    Constant("bundleId") {
      context?.packageName ?: ""
    }

    // Based on:
    //  - https://github.com/zoontek/react-native-bootsplash/blob/7.1.0/android/src/main/java/com/zoontek/rnbootsplash/RNBootSplashModuleImpl.kt#L226
    Constant("isSystemDarkMode") {
      val currentContext = context
      if (currentContext == null) return@Constant false
      val uiMode =
        currentContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
      return@Constant uiMode == Configuration.UI_MODE_NIGHT_YES
    }

    // Based on:
    //  - https://github.com/sAleksovski/react-native-android-widget/blob/v0.20.1/android/src/main/java/com/reactnativeandroidwidget/RNWidgetProvider.java#L123-L130
    Function("launchAppViaIntent") {
      val currentContext = context
      if (currentContext !== null) {
        try {
          val launchIntent = currentContext.getPackageManager().getLaunchIntentForPackage(currentContext.getPackageName())
          currentContext.startActivity(launchIntent)
        } catch (e: Exception) {
          e.printStackTrace()
        }
      }
    }

    // Based on:
    //  - https://github.com/expo/expo/blob/sdk-55/packages/expo-file-system/android/src/main/java/expo/modules/filesystem/legacy/FileSystemLegacyModule.kt#L294-L353
    AsyncFunction("saveBundledAssetToURI") { assetName: String, toUri: String ->
      val fromUri = Uri.parse(assetName)
      val toUri = Uri.parse(toUri)

      if (fromUri.scheme == null) {
        // this is probably an asset embedded by the packager in resources
        val inputStream = openResourceInputStream(assetName)
        val out: OutputStream = FileOutputStream(toUri.toFile())
        IOUtils.copy(inputStream, out)
      }
    }

    AsyncFunction("getAudioAssets") { assetOptions: AssetsOptions ->
      val currentContext = context
      if (currentContext == null) throw Exception("React Context is currently undefined.")
      return@AsyncFunction getAssets(currentContext, assetOptions)
    }

    AsyncFunction("syncRequest") { address: String, fingerprint: String, token: String, method: String, path: String, body: String ->
      sync.request(address, fingerprint, token, method, path, body)
    }
    AsyncFunction("syncDiscover") { sync.discover() }
    AsyncFunction("syncInspect") { uri: String, size: Double, mtime: Double, hash: String ->
      sync.inspect(uri, size.toLong(), mtime.toLong(), hash)
    }
    AsyncFunction("syncUpload") { address: String, fingerprint: String, token: String, hash: String, size: Double, uri: String ->
      sync.upload(address, fingerprint, token, hash, size.toLong(), uri)
    }
    AsyncFunction("syncPrepareArtwork") { rows: String -> sync.prepareArtwork(rows) }
    AsyncFunction("syncFinishArtwork") { sync.finishArtwork() }
    AsyncFunction("syncUploadArtwork") { address: String, fingerprint: String, token: String, hash: String, uri: String, size: Double ->
      sync.uploadArtwork(address, fingerprint, token, hash, uri, size.toLong())
    }
    AsyncFunction("syncAllowCoverFolder") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null || coverFolderPicker != null) promise.reject("ERR_COVER_FOLDER", "Open the sync screen before selecting a folder.", null)
      else {
        coverFolderPicker = promise
        activity.runOnUiThread {
          try {
            val intent = android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT_TREE)
              .addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or android.content.Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
              .putExtra(android.content.Intent.EXTRA_LOCAL_ONLY, true)
            activity.startActivityForResult(intent, 53118)
          } catch (error: Exception) {
            coverFolderPicker = null
            promise.reject("ERR_COVER_FOLDER", "Android could not open the folder picker.", error)
          }
        }
      }
    }
    AsyncFunction("syncDownload") { address: String, fingerprint: String, token: String, hash: String, filename: String, size: Double ->
      sync.download(address, fingerprint, token, hash, filename, size.toLong())
    }
    AsyncFunction("syncSavePeer") { value: String -> sync.savePeer(value) }
    AsyncFunction("syncLoadPeer") { sync.loadPeer() }
    AsyncFunction("syncScanCode") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) promise.reject("ERR_SYNC_QR", "Open the music app before scanning.", null)
      else activity.runOnUiThread {
        GmsBarcodeScanning.getClient(activity).startScan()
          .addOnSuccessListener { result -> promise.resolve(result.rawValue ?: "") }
          .addOnCanceledListener { promise.resolve("") }
          .addOnFailureListener { error -> promise.reject("ERR_SYNC_QR", "QR scanner unavailable. Paste the pairing code instead.", error) }
      }
    }
    AsyncFunction("syncDelete") { uri: String, hash: String, promise: Promise ->
      try {
        val media = sync.findAudio(uri, hash)
        val resolver = context?.contentResolver ?: error("Android storage is unavailable.")
        if (media == null) promise.resolve(true)
        else try {
          promise.resolve(resolver.delete(media, null, null) == 1)
        } catch (error: SecurityException) {
          val activity = appContext.currentActivity
          if (Build.VERSION.SDK_INT < 30 || activity == null || deleteConfirmation != null) {
            promise.reject("ERR_SYNC_DELETE", "Android approval is required to remove this file.", error)
          } else {
            deleteConfirmation = promise
            activity.runOnUiThread {
              try {
                val request = MediaStore.createDeleteRequest(resolver, listOf(media))
                activity.startIntentSenderForResult(request.intentSender, 53117, null, 0, 0, 0)
              } catch (failure: Exception) {
                deleteConfirmation = null
                promise.reject("ERR_SYNC_DELETE", "Android could not open deletion approval.", failure)
              }
            }
          }
        }
      } catch (error: Exception) { promise.reject("ERR_SYNC_DELETE", error.message, error) }
    }
    OnActivityResult { _, result ->
      if (result.requestCode == 53118) {
        val promise = coverFolderPicker
        coverFolderPicker = null
        try {
          val uri = result.data?.data
          if (result.resultCode == Activity.RESULT_OK && uri != null) {
            ArtworkSync(requireNotNull(context)).rememberTree(uri)
            promise?.resolve(true)
          } else promise?.resolve(false)
        } catch (error: Exception) { promise?.reject("ERR_COVER_FOLDER", error.message, error) }
      }
      if (result.requestCode == 53117) {
        deleteConfirmation?.resolve(result.resultCode == Activity.RESULT_OK)
        deleteConfirmation = null
      }
    }

    AsyncFunction("getFontName") { fontUri: String ->
      val currentContext = context
      if (currentContext == null) throw IllegalStateException("React Context is currently undefined.")
      return@AsyncFunction getFontName(currentContext, Uri.parse(fontUri))
    }
  }

  //#region `saveBundledAssetToURI` Utils
  // extension functions of Uri class
  private fun Uri.toFile() = if (this.path != null) {
    File(this.path!!)
  } else {
    throw IOException("Invalid Uri: $this")
  }

  @SuppressLint("DiscouragedApi")
  @Throws(IOException::class)
  private fun openResourceInputStream(resourceName: String?): InputStream {
    val currentContext = context
    if (currentContext == null) throw Exception("React Context is currently undefined.")
    var resourceId = currentContext.resources.getIdentifier(resourceName, "raw", currentContext.packageName)
    if (resourceId == 0) {
      // this resource doesn't exist in the raw folder, so try drawable
      resourceId = currentContext.resources.getIdentifier(resourceName, "drawable", currentContext.packageName)
      if (resourceId == 0) {
        throw FileNotFoundException("No resource found with the name '$resourceName'")
      }
    }
    return currentContext.resources.openRawResource(resourceId)
  }
  //#endregion
}
