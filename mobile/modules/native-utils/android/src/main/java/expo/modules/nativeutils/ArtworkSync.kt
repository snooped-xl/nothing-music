// SPDX-License-Identifier: AGPL-3.0-only
package expo.modules.nativeutils

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.text.Normalizer
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

private const val transferLimit = 4L * 1024 * 1024
private val extensions = listOf("jpg", "jpeg", "png", "webp", "avif", "gif", "bmp", "tif", "tiff", "heic", "heif")
private val commonNames = listOf("cover", "folder", "front", "albumart", "album")
private fun canonicalName(text: String) = Normalizer.normalize(text, Normalizer.Form.NFC).lowercase(Locale.ROOT)
private data class ImageSource(val uri: String, val size: Long)
private data class PreparedImage(val uri: String, val size: Long, val hash: String)

/** Finds only sibling covers of a scanned audio file or artwork already selected by the music app. */
internal class ArtworkSync(private val context: Context) {
  private val staged = File(context.cacheDir, "nothing-sync-artwork")
  private val resolver get() = context.contentResolver
  private val preferences get() = context.getSharedPreferences("sync-artwork", Context.MODE_PRIVATE)

  fun rememberTree(uri: Uri) {
    require(uri.authority == "com.android.externalstorage.documents" && DocumentsContract.isTreeUri(uri)) {
      "Choose the device or SD card folder containing your music."
    }
    val trees = preferences.getStringSet("trees", emptySet()).orEmpty() + uri.toString()
    resolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
    preferences.edit().putStringSet("trees", trees).apply()
  }

  private fun directoryId(folder: File): String? {
    val primary = Environment.getExternalStorageDirectory()
    if (folder.toPath().startsWith(primary.toPath()))
      return "primary:" + primary.toPath().relativize(folder.toPath()).toString()
    val manager = context.getSystemService(Context.STORAGE_SERVICE) as StorageManager
    for (volume in manager.storageVolumes) {
      val uuid = volume.uuid ?: continue
      val root = if (Build.VERSION.SDK_INT >= 30) volume.directory else File("/storage", uuid)
      if (root != null && folder.toPath().startsWith(root.toPath()))
        return "$uuid:" + root.toPath().relativize(folder.toPath()).toString()
    }
    return null
  }

  private fun listImages(folder: File, trees: List<Uri>): Map<String, ImageSource> {
    val names = mutableMapOf<String, ImageSource>()
    fun add(name: String, source: ImageSource) {
      if (canonicalName(name.substringAfterLast('.', "")) in extensions)
        names.putIfAbsent(canonicalName(name), source)
    }
    // Other apps' images may be invisible to the audio permission, even when File.listFiles succeeds.
    if (trees.isNotEmpty()) {
      val id = directoryId(folder)
      if (id != null) for (tree in trees) {
        val root = DocumentsContract.getTreeDocumentId(tree)
        if (id != root && !id.startsWith(if (root.endsWith(':')) root else "$root/")) continue
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
        runCatching {
          resolver.query(children, arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE), null, null, null)?.use { rows ->
            while (rows.moveToNext()) {
              val uri = DocumentsContract.buildDocumentUriUsingTree(tree, rows.getString(0))
              add(rows.getString(1), ImageSource(uri.toString(), if (rows.isNull(2)) -1 else rows.getLong(2)))
            }
          }
        }
      }
    }
    runCatching { folder.listFiles() }.getOrNull()?.forEach { file ->
      if (canonicalName(file.extension) in extensions && file.isFile && file.canRead())
        add(file.name, ImageSource("file://${file.path}", file.length()))
    }
    return names
  }

  private fun open(uri: String): InputStream = if (uri.startsWith("content://")) {
    requireNotNull(resolver.openInputStream(Uri.parse(uri)))
  } else {
    require(uri.startsWith("file:///"))
    File(uri.removePrefix("file://")).inputStream()
  }

  private fun digest(input: InputStream): String {
    val sha = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(32 * 1024)
    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      sha.update(buffer, 0, n)
    }
    return sha.digest().joinToString("") { "%02x".format(it) }
  }

  private fun prepare(source: ImageSource): PreparedImage {
    // Some document providers leave COLUMN_SIZE null, even for small original images.
    // Measure up to the transfer limit before deciding whether to downsample.
    val byteCount = if (source.size > 0) source.size else open(source.uri).use { input ->
      val buffer = ByteArray(32 * 1024)
      var size = 0L
      while (size <= transferLimit) {
        val count = input.read(buffer)
        if (count < 0) break
        size += count
      }
      size
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(source.uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    // TIFF and AVIF aren't decodable on all Android versions. Forward their original
    // bytes when small enough so the desktop's decoder can handle them.
    val original = byteCount in 1..transferLimit
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      val header = ByteArray(12)
      open(source.uri).use { java.io.DataInputStream(it).readFully(header) }
      val tiff = header.take(4) == listOf<Byte>(73, 73, 42, 0) || header.take(4) == listOf<Byte>(77, 77, 0, 42)
      val isoImage = String(header, 4, 4, Charsets.US_ASCII) == "ftyp" &&
        String(header, 8, 4, Charsets.US_ASCII) in setOf("avif", "avis", "heic", "heix", "hevc", "mif1")
      require(original && (tiff || isoImage)) { "The cover image could not be decoded." }
    }
    if (original) return PreparedImage(source.uri, byteCount, open(source.uri).use(::digest))
    require(source.size <= 64L * 1024 * 1024 && bounds.outWidth > 0 && bounds.outHeight > 0) {
      "The cover image is too large."
    }
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 896) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    val bitmap = requireNotNull(open(source.uri).use { BitmapFactory.decodeStream(it, null, options) })
    staged.mkdirs()
    val format = if (bitmap.hasAlpha()) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
    val file = File.createTempFile("cover-", ".image", staged)
    try {
      check(file.outputStream().use { bitmap.compress(format, 92, it) })
      require(file.length() in 1..transferLimit)
      return PreparedImage("file://${file.path}", file.length(), file.inputStream().use(::digest))
    } finally { bitmap.recycle() }
  }

  fun prepareBatch(json: String): String {
    clear()
    val rows = JSONArray(json)
    require(rows.length() <= 128)
    val trees = preferences.getStringSet("trees", emptySet()).orEmpty().map { Uri.parse(it) }
    val folders = mutableMapOf<File, Map<String, ImageSource>>()
    val prepared = mutableMapOf<String, PreparedImage?>()
    val items = JSONArray()
    var failed = 0
    for (index in 0 until rows.length()) {
      val row = rows.getJSONObject(index)
      val audio = File(row.getString("uri").removePrefix("file://"))
      val folder = audio.parentFile ?: continue
      var unreadable = false
      fun candidate(source: ImageSource?, kind: String): Boolean {
        if (source == null) return false
        if (!prepared.containsKey(source.uri)) prepared[source.uri] = runCatching { prepare(source) }.getOrNull()
        val image = prepared[source.uri]
        if (image == null) { unreadable = true; return false }
        items.put(JSONObject().put("track", row.getString("track")).put("image", image.hash)
          .put("kind", kind).put("uri", image.uri).put("size", image.size))
        return true
      }
      fun stored(key: String): ImageSource? {
        if (row.isNull(key)) return null
        val uri = row.getString(key)
        return ImageSource(uri, if (uri.startsWith("file:///")) File(uri.removePrefix("file://")).length() else -1)
      }
      if (candidate(stored("custom"), "custom")) continue
      val names = folders.getOrPut(folder) { listImages(folder, trees) }
      val stems = mutableListOf(canonicalName(audio.nameWithoutExtension))
      if (row.optBoolean("folder")) stems.addAll(commonNames)
      val matched = stems.any { stem -> extensions.any { ext -> candidate(names["$stem.$ext"], "sidecar") } }
      if (matched || candidate(stored("embedded"), "album") || candidate(stored("album"), "album")) continue
      if (unreadable) failed++
    }
    return JSONObject().put("items", items).put("failed", failed).toString()
  }

  fun clear() { staged.listFiles()?.forEach { it.delete() } }
}
