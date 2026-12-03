// SPDX-License-Identifier: AGPL-3.0-only
package expo.modules.nativeutils

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

private const val service = "nothing-music-sync"
private const val api = "/api/nothing-music/v1"
private val directory = "${Environment.DIRECTORY_MUSIC}/Nothing Music/"
private const val maxJson = 48 * 1024 * 1024
private val digestPattern = Regex("[a-f0-9]{64}")

internal class MusicSync(private val context: Context) {
  private fun connect(address: String, fingerprint: String, token: String, path: String, method: String): HttpsURLConnection {
    val base = URL(address)
    require(base.protocol == "https" && base.port in 1..65535 && base.path.isEmpty() &&
      base.userInfo == null && base.query == null && base.ref == null && digestPattern.matches(fingerprint))
    require(path.startsWith("/") && !path.startsWith("//"))
    val trust = object : X509TrustManager {
      override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
      override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
        throw CertificateException("Server certificate required.")
      override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
        val leaf = chain.firstOrNull() ?: throw CertificateException("Missing desktop certificate.")
        leaf.checkValidity()
        val actual = hex(MessageDigest.getInstance("SHA-256").digest(leaf.encoded))
        if (actual != fingerprint) throw CertificateException("The desktop certificate changed. Pair it again.")
      }
    }
    val connection = URL(address + api + path).openConnection() as HttpsURLConnection
    val tls = SSLContext.getInstance("TLS")
    tls.init(null, arrayOf(trust), null)
    connection.sslSocketFactory = tls.socketFactory
    // The QR pin authenticates this certificate independently of its LAN address.
    connection.hostnameVerifier = javax.net.ssl.HostnameVerifier { _, session ->
      val leaf = session.peerCertificates.first()
      hex(MessageDigest.getInstance("SHA-256").digest(leaf.encoded)) == fingerprint
    }
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 10_000
    connection.readTimeout = if (path == "/status") 5_000 else 60_000
    connection.requestMethod = method
    if (token.isNotEmpty()) connection.setRequestProperty("Authorization", "Bearer $token")
    return connection
  }

  fun request(address: String, fingerprint: String, token: String, method: String, path: String, body: String): String {
    val connection = connect(address, fingerprint, token, path, method)
    try {
      if (method == "POST") {
        val bytes = body.toByteArray(Charsets.UTF_8)
        require(bytes.size <= maxJson)
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setFixedLengthStreamingMode(bytes.size)
        connection.outputStream.use { it.write(bytes) }
      }
      checkStatus(connection)
      return connection.inputStream.use { stream ->
        val output = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(32 * 1024)
        while (true) {
          val count = stream.read(buffer)
          if (count < 0) break
          check(output.size() + count <= maxJson) { "The library response is too large." }
          output.write(buffer, 0, count)
        }
        output.toString("UTF-8")
      }
    } finally {
      connection.disconnect()
    }
  }

  fun discover(): String {
    val result = JSONArray()
    DatagramSocket().use { socket ->
      socket.broadcast = true
      socket.soTimeout = 450
      val bytes = "$service?1".toByteArray(Charsets.UTF_8)
      socket.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName("255.255.255.255"), 53327))
      val end = android.os.SystemClock.elapsedRealtime() + 1_100
      while (android.os.SystemClock.elapsedRealtime() < end) {
        val packet = DatagramPacket(ByteArray(1024), 1024)
        try {
          socket.receive(packet)
          val data = JSONObject(String(packet.data, 0, packet.length, Charsets.UTF_8))
          val port = data.optInt("port")
          if (data.optString("service") == service && data.optInt("version") == 1 &&
            digestPattern.matches(data.optString("fingerprint")) && port in 1..65535) {
            result.put(JSONObject().put("address", "https://${packet.address.hostAddress}:$port")
              .put("fingerprint", data.getString("fingerprint")))
          }
        } catch (_: SocketTimeoutException) {
          break
        } catch (_: org.json.JSONException) { }
      }
    }
    return result.toString()
  }

  fun hash(uri: String): String = open(uri).use { sha256(it) }

  fun inspect(uri: String, previousSize: Long, previousModified: Long, previousHash: String): Bundle? {
    val file = localFile(uri)
    val size = file.length()
    val modified = file.lastModified()
    if (size <= 0 || !file.isFile || !file.canRead()) return null
    val hash = if (size == previousSize && modified > 0 && modified == previousModified &&
      digestPattern.matches(previousHash)) previousHash else file.inputStream().use { sha256(it) }
    check(file.length() == size && file.lastModified() == modified) { "The Android audio changed during sync." }
    return Bundle().apply {
      putString("filename", file.name)
      putDouble("size", size.toDouble())
      putDouble("mtime", modified.toDouble())
      putString("hash", hash)
    }
  }

  fun upload(address: String, fingerprint: String, token: String, hash: String, size: Long, uri: String) {
    require(digestPattern.matches(hash) && size > 0)
    val head = connect(address, fingerprint, token, "/upload/$hash", "HEAD")
    val offset = try {
      checkStatus(head)
      head.getHeaderField("X-Offset")?.toLongOrNull() ?: error("Desktop returned no upload offset.")
    } finally { head.disconnect() }
    require(offset in 0..size) { "Invalid upload offset." }
    val upload = connect(address, fingerprint, token, "/upload/$hash?offset=$offset", "PUT")
    try {
      upload.doOutput = true
      upload.setFixedLengthStreamingMode(size - offset)
      upload.outputStream.use { output ->
        if (offset < size) open(uri).use { input ->
          var skip = offset
          while (skip > 0) {
            val read = input.skip(skip)
            if (read <= 0) error("The Android audio changed during sync.")
            skip -= read
          }
          input.copyTo(output)
        }
      }
      checkStatus(upload)
    } finally { upload.disconnect() }
  }

  fun prepareArtwork(rows: String): String = ArtworkSync(context).prepareBatch(rows)
  fun finishArtwork() = ArtworkSync(context).clear()
  fun uploadArtwork(address: String, fingerprint: String, token: String, hash: String, uri: String, size: Long) {
    require(digestPattern.matches(hash) && size in 1..4L * 1024 * 1024)
    val connection = connect(address, fingerprint, token, "/artwork/$hash", "PUT")
    try {
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/octet-stream")
      connection.setFixedLengthStreamingMode(size)
      connection.outputStream.use { output -> open(uri).use { it.copyTo(output) } }
      checkStatus(connection)
    } finally { connection.disconnect() }
  }

  fun download(address: String, fingerprint: String, token: String, hash: String, filename: String, size: Long): String {
    require(Build.VERSION.SDK_INT >= 29) { "Library sync requires Android 10 or later." }
    require(digestPattern.matches(hash) && size > 0)
    val basename = File(filename)
    val extension = basename.extension.lowercase()
    val name = "$hash-${basename.name}"
    val mime = when (extension) {
      "ogg", "oga", "opus" -> "audio/ogg"
      "mp4", "m4b", "m4p", "m4r", "alac" -> "audio/mp4"
      "webm" -> "audio/webm"
      else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
        ?.takeIf { it.startsWith("audio/") }
        ?: error("Android could not import .${extension} audio.")
    }
    val resolver = context.contentResolver
    val store = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    resolver.query(
      store, arrayOf(MediaStore.Audio.Media._ID),
      "${MediaStore.Audio.Media.DISPLAY_NAME} LIKE ? AND ${MediaStore.Audio.Media.RELATIVE_PATH} = ?",
      arrayOf("$hash-%", directory), null
    )?.use { rows ->
      while (rows.moveToNext()) {
        val existing = ContentUris.withAppendedId(store, rows.getLong(0))
        if (runCatching { hash(existing.toString()) }.getOrNull() == hash) return existing.toString()
      }
    }
    val cache = File(context.cacheDir, "music-sync")
    cache.mkdirs()
    val part = File(cache, "$hash.part")
    if (part.length() > size) check(part.delete()) { "Android could not reset the partial download." }
    val offset = part.length()
    require(StatFs(cache.path).availableBytes >= size + (size - offset)) { "Android storage is full." }
    if (offset < size) {
      val connection = connect(address, fingerprint, token, "/audio/$hash", "GET")
      try {
        if (offset > 0) {
          connection.setRequestProperty("Range", "bytes=$offset-")
          connection.setRequestProperty("If-Range", "\"$hash\"")
        }
        checkStatus(connection)
        val append = connection.responseCode == 206
        check(connection.responseCode == 200 ||
          (append && offset > 0 && connection.getHeaderField("Content-Range") == "bytes $offset-${size - 1}/$size")
        ) { "Desktop returned an invalid download range. Retry sync." }
        check(connection.contentLengthLong == if (append) size - offset else size) { "Desktop audio size changed." }
        FileOutputStream(part, append).use { target ->
          connection.inputStream.use { it.copyTo(target) }
          target.fd.sync()
        }
      } finally { connection.disconnect() }
    }
    if (part.length() != size || part.inputStream().use { sha256(it) } != hash) {
      part.delete()
      error("Downloaded audio failed verification. Retry sync.")
    }
    val values = ContentValues().apply {
      put(MediaStore.Audio.Media.DISPLAY_NAME, name)
      put(MediaStore.Audio.Media.MIME_TYPE, mime)
      put(MediaStore.Audio.Media.RELATIVE_PATH, directory)
      put(MediaStore.Audio.Media.IS_PENDING, 1)
    }
    val media = resolver.insert(store, values) ?: error("Android could not create the audio file.")
    try {
      val target = resolver.openOutputStream(media, "w") ?: error("Android audio storage is unavailable.")
      target.use { output -> part.inputStream().use { it.copyTo(output) } }
      check(resolver.update(media, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null) == 1) {
        "Android could not publish the downloaded audio."
      }
    } catch (error: Exception) {
      runCatching { resolver.delete(media, null, null) }
      throw error
    }
    part.delete()
    return media.toString()
  }

  fun findAudio(uri: String, expectedHash: String): Uri? {
    require(digestPattern.matches(expectedHash))
    val path = localFile(uri)
    val store = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val projection = if (Build.VERSION.SDK_INT >= 29)
      arrayOf(MediaStore.Audio.Media._ID, MediaStore.Audio.Media.VOLUME_NAME)
    else arrayOf(MediaStore.Audio.Media._ID)
    val media = context.contentResolver.query(
      store, projection, "${MediaStore.Audio.Media.DATA} = ?", arrayOf(path.absolutePath), null
    )?.use { rows ->
      if (!rows.moveToFirst()) null
      else ContentUris.withAppendedId(
        if (Build.VERSION.SDK_INT >= 29) MediaStore.Audio.Media.getContentUri(rows.getString(1)) else store,
        rows.getLong(0)
      )
    }
    if (media == null && !path.exists()) return null
    check(hash(uri) == expectedHash) { "This file changed after approval. Review it before deletion." }
    return media ?: error("Android could not locate this audio file for deletion.")
  }

  fun savePeer(value: String) {
    val preferences = context.getSharedPreferences("music-sync-private", Context.MODE_PRIVATE)
    if (value.isBlank()) {
      check(preferences.edit().remove("peer").commit())
      return
    }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, peerKey())
    val payload = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    check(preferences.edit().putString("peer", Base64.encodeToString(payload, Base64.NO_WRAP)).commit())
  }

  fun loadPeer(): String {
    val content = context.getSharedPreferences("music-sync-private", Context.MODE_PRIVATE).getString("peer", null) ?: return ""
    val bytes = Base64.decode(content, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, peerKey(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
    return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
  }

  private fun peerKey(): SecretKey {
    val alias = "nothing-music-sync-peer"
    val stores = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    return (stores.getKey(alias, null) as? SecretKey) ?: KeyGenerator.getInstance(
      KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore",
    ).apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  private fun open(uri: String): InputStream = if (uri.startsWith("content://")) {
    context.contentResolver.openInputStream(Uri.parse(uri)) ?: error("Audio file is unavailable.")
  } else localFile(uri).inputStream()

  private fun localFile(uri: String): File {
    // The audio scanner prefixes MediaStore's raw absolute path with "file://".
    // Decoding it would change literal %, # and ? characters in filenames.
    require(uri.startsWith("file:///"))
    return File(uri.removePrefix("file://"))
  }
  private fun checkStatus(connection: HttpsURLConnection) {
    val status = connection.responseCode
    if (status in 200..299) return
    val body = connection.errorStream?.use { stream ->
      val bytes = ByteArray(2048)
      val count = stream.read(bytes)
      if (count <= 0) "" else String(bytes, 0, count, Charsets.UTF_8)
    }
    val detail = runCatching { JSONObject(body ?: "").optString("error") }.getOrNull()
    error(detail?.takeIf { it.isNotBlank() } ?: "Desktop answered HTTP $status.")
  }
  private fun sha256(input: InputStream): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(128 * 1024)
    while (true) {
      val count = input.read(buffer)
      if (count < 0) return hex(digest.digest())
      digest.update(buffer, 0, count)
    }
  }
  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
}
