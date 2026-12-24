package test.nearbyradio

import android.app.Activity
import android.os.Bundle
import android.util.Base64
import android.view.WindowManager
import android.widget.TextView
import expo.modules.nearbylink.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.net.InetAddress
import java.net.ServerSocket
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/**
 * The app's own nearby radio code (RadioKit, compiled from the module's folder) behind JSON lines on 127.0.0.1:7070:
 * what NearbyLinkModule.kt does for JavaScript (docs/fleet-simulation.md, Real radios). For emulators only: anyone who
 * reaches the port may use the radios, and files are made up.
 */
class Main : Activity() {
  private companion object {
    @Volatile var begun = false
  }

  private val io = Executors.newCachedThreadPool()
  private val outs = CopyOnWriteArrayList<PrintWriter>()
  @Volatile private var linkTune = LinkTunables()
  private val events = object : RadioEvents {
    override fun found(seen: Map<String, Any?>) = emit("onFound", seen)
    override fun advert(heard: Map<String, Any?>) = emit("onAdvert", heard)
    override fun formSalt(salt: String, rssi: Int) = emit("onFormSalt", mapOf("salt" to salt, "rssi" to rssi))
    override fun salt(salt: String) = emit("onSalt", mapOf("salt" to salt))
    override fun pipe(linkId: String, salt: String) = emit("onPipe", mapOf("linkId" to linkId, "salt" to salt))
    override fun refused(hostId: String) = emit("onRefused", mapOf("hostId" to hostId))
    override fun linkDown(linkId: String, code: NearbyCode) = emit("onLinkDown", mapOf("linkId" to linkId, "code" to code.name))
    override fun findError(code: NearbyCode) = emit("onFindError", mapOf("code" to code.name))
  }
  private val links = LinkRegistry({ listOf(filesDir, cacheDir) }, { linkTune }, events)
  private val kit by lazy { RadioKit(applicationContext, links, { linkTune }, events) }

  private fun wrap(v: Any?): Any = when (v) {
    null, is Unit -> JSONObject.NULL
    is ByteArray -> Base64.encodeToString(v, Base64.NO_WRAP)
    is Map<*, *> -> JSONObject().also { o -> v.forEach { (k, x) -> o.put(k.toString(), wrap(x)) } }
    is List<*> -> JSONArray().also { a -> v.forEach { a.put(wrap(it)) } }
    else -> v
  }
  private fun plain(v: Any?): Any? = when (v) {
    JSONObject.NULL -> null
    is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
    is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
    else -> v
  }
  private fun line(o: JSONObject) { val s = o.toString(); for (w in outs) synchronized(w) { w.println(s); w.flush() } }
  private fun emit(name: String, body: Map<String, Any?>) = line(JSONObject().put("event", name).put("body", wrap(body)))

  @Suppress("UNCHECKED_CAST")
  private fun call(cmd: String, a: JSONArray): Any? {
    fun s(i: Int) = a.getString(i)
    fun n(i: Int) = a.getLong(i)
    fun b(i: Int) = Base64.decode(a.getString(i), Base64.NO_WRAP)
    fun m(i: Int) = plain(a.getJSONObject(i)) as Map<String, Any?>
    return when (cmd) {
      "capabilities" -> Radios.capabilities(this)
      "configureLinks" -> run { linkTune = FindTunables.links(m(0)); null }
      "startFind" -> run { val k = b(1); kit.startFind(b(0), (0 until k.size / 32).map { k.copyOfRange(it * 32, it * 32 + 32) }, b(2), b(3), FindTunables.of(m(4))) }
      "updateFind" -> kit.updateFind(b(0), b(1))
      "stopFind" -> kit.stopFind()
      "holdScan" -> kit.holdScan(a.getBoolean(0))
      "holdSalt" -> kit.holdSalt(a.getBoolean(0))
      "openPipe" -> kit.openPipe(s(0), s(1), n(2).toInt()).id
      "host" -> kit.host(s(0), m(1), n(2)).let { it.details + ("hostId" to it.id) }
      "hostLink" -> kit.hostLink(s(0)).id
      "takeDown" -> kit.takeDown(s(0))
      "join" -> kit.join(s(0), m(1), n(2)).id
      "sendOpening" -> links.get(s(0)).sendOpening(b(1))
      "receiveOpening" -> links.get(s(0)).receiveOpening(n(1).toInt(), n(2))
      "secure" -> links.get(s(0)).secure(b(1), b(2))
      "send" -> links.get(s(0)).send(b(1))
      "receive" -> links.get(s(0)).receive()
      "sendFile" -> links.get(s(0)).sendFile(s(1), File(filesDir, s(2)), File(filesDir, s(2)).length())
      "receiveFile" -> links.get(s(0)).receiveFile(s(1), File(filesDir, s(2)), n(3), n(4)).let { mapOf("size" to it.size, "sha256" to it.sha256) }
      "cancelFile" -> links.get(s(0)).cancelFile(s(1))
      "closeLink" -> links.get(s(0)).close()
      "stopAll" -> run { kit.stopAll(); links.closeAll() }
      // A file of so many bytes, the same on every phone; answers its hash.
      "makeFile" -> run {
        val sha = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(1 shl 16).also { java.util.Random(n(1)).nextBytes(it) }
        File(filesDir, s(0)).outputStream().use { o ->
          var left = n(1)
          while (left > 0) { val k = minOf(left, buf.size.toLong()).toInt(); o.write(buf, 0, k); sha.update(buf, 0, k); left -= k }
        }
        sha.digest().joinToString("") { "%02x".format(it) }
      }
      "deleteFile" -> File(filesDir, s(0)).delete()
      else -> throw IllegalArgumentException(cmd)
    }
  }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContentView(TextView(this).apply { text = "nearby radio" })
    // Android makes the screen again when something about the phone changes, as it does just after a start. The first one's
    // radios and port go on: a second port failed, and took the radios with it, so the phone heard nobody.
    if (begun) return
    begun = true
    io.execute {
      val server = ServerSocket(7070, 4, InetAddress.getByName("127.0.0.1"))
      while (true) {
        val sock = server.accept()
        io.execute {
          val out = PrintWriter(sock.getOutputStream().bufferedWriter()); outs.add(out)
          try {
            sock.getInputStream().bufferedReader().forEachLine { l ->
              val o = JSONObject(l)
              io.execute {
                val r = JSONObject().put("id", o.get("id"))
                try { r.put("ok", wrap(call(o.getString("cmd"), o.optJSONArray("args") ?: JSONArray()))) }
                catch (e: NearbyException) { r.put("err", e.code.name).put("msg", "${e.message} / ${e.cause}") }
                catch (e: Throwable) { r.put("err", "THROW").put("msg", e.toString()) }
                line(r)
              }
            }
          } catch (_: Exception) {}
          outs.remove(out)
        }
      }
    }
  }
}
