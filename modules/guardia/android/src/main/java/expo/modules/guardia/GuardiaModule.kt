package expo.modules.guardia

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.ConnectivityManager
import android.os.BatteryManager
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.Inet4Address
import java.net.NetworkInterface
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.ceil

class GuardiaModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Guardia")
    Events("onTick", "onAlarm", "onSegment", "onCapture")

    OnCreate {
      keepLastError(context)
      note(context, "idle")
      GuardiaService.clearSeen(context)
      Watchdog.onTick = { sendEvent("onTick", emptyMap<String, Any>()) }
      Watchdog.onAlarm = { active -> sendEvent("onAlarm", mapOf("active" to active)) }
      Voice.onCapture = { pcm, level -> sendEvent("onCapture", mapOf("pcm" to pcm, "level" to level)) }
      Studio.onSegment = { s ->
        sendEvent(
          "onSegment",
          mapOf(
            "path" to s.path,
            "kind" to s.kind,
            "start" to s.startMs.toDouble(),
            "end" to s.endMs.toDouble(),
            "bytes" to File(s.path).length().toDouble(),
            "video" to s.video
          )
        )
      }
    }

    OnDestroy {
      Studio.onSegment = null
      Voice.onCapture = null
      Watchdog.onTick = null
      Watchdog.onAlarm = null
    }

    // Con l'app davanti l'avviso di chiusura non serve più.
    OnActivityEntersForeground { GuardiaService.clearSeen(context) }

    Function("start") { role: String, title: String, text: String ->
      GuardiaService.start(context, role, title, text)
      note(context, role)
      if (role == "baby") Ear.open(context)
      Watchdog.start(context)
    }

    Function("stop") {
      Watchdog.stop()
      Voice.stop()
      Ear.close()
      GuardiaService.stop(context)
      note(context, "idle")
    }

    Function("arm") { ms: Int ->
      Watchdog.arm(ms.toLong())
      GuardiaService.setListening(context, true)
      note(context, "parent, listening")
    }
    Function("disarm") {
      Watchdog.disarm()
      GuardiaService.setListening(context, false)
      note(context, "parent, finished")
    }
    Function("beat") { Watchdog.beat() }
    Function("snooze") { ms: Int -> Watchdog.snooze(ms.toLong()) }
    Function("setSound") { name: String ->
      Watchdog.sound = name
      GuardiaService.setSound(context, name)
    }
    Function("setFollowRinger") { on: Boolean ->
      Watchdog.followRinger = on
      GuardiaService.setFollowRinger(context, on)
    }
    Function("lastExits") { lastExits() }
    Function("testAlarm") { Watchdog.test(context) }

    Function("notice") { channel: String, title: String, text: String ->
      GuardiaService.notice(context, channel, title, text)
    }
    Function("clearNotice") { GuardiaService.clearNotice(context) }

    Function("play") { path: String, volume: Double -> Voice.play(context, path, volume.toFloat()) }
    Function("setPlayVolume") { volume: Double -> Voice.setVolume(volume.toFloat()) }
    Function("hush") { Voice.hush() }
    Function("say") { pcm: String -> Voice.say(context, pcm) }
    Function("playLevel") { Voice.level() }
    Function("capture") { on: Boolean -> Voice.capture(on) }
    Function("cry") { Ear.score() }
    Function("motion") { Studio.takeMotion() }

    Function("canRecord") { true }
    Function("record") { folder: String, mode: String, preMs: Int, postMs: Int ->
      Studio.configure(folder, mode, preMs, postMs)
    }
    AsyncFunction("recordEnd") { Studio.finish() }
    Function("mark") { Studio.recorder.mark() }
    Function("setZoom") { factor: Double -> Studio.zoom = factor.toFloat().coerceIn(1f, 4f) }
    Function("takeLevels") { Studio.takeLevels() }
    Function("freeSpace") { context.filesDir.usableSpace.toDouble() }
    Function("keepOutOfBackup") { _: String -> }

    Function("readChunk") { path: String, offset: Double, length: Int ->
      try {
        RandomAccessFile(path, "r").use { f ->
          f.seek(offset.toLong())
          val data = ByteArray(minOf(length.toLong(), f.length() - offset.toLong()).toInt().coerceAtLeast(0))
          f.readFully(data)
          Base64.encodeToString(data, Base64.NO_WRAP)
        }
      } catch (e: IOException) {
        null
      }
    }
    Function("writeChunk") { path: String, offset: Double, data: String ->
      RandomAccessFile(path, "rw").use { f ->
        f.setLength(offset.toLong())
        f.seek(offset.toLong())
        f.write(Base64.decode(data, Base64.DEFAULT))
      }
    }
    Function("buzz") { Watchdog.buzz(context) }
    Function("getAddresses") { addresses() }
    Function("networkId") {
      (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).boundNetworkForProcess?.toString() ?: ""
    }

    AsyncFunction("findOpen") { hosts: List<String>, port: Int, timeoutMs: Int ->
      Finder.find(context, hosts, port, timeoutMs)
    }

    Function("getBattery") {
      val i = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = i?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = i?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
      mapOf(
        "level" to if (level < 0) -1.0 else level.toDouble() / scale,
        "charging" to ((i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
      )
    }

    Function("getVolume") {
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      audio.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() /
        audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    }

    Function("getAlarmVolume") { alarmVolume() }

    Function("raiseAlarmVolume") {
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      try {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
        audio.setStreamVolume(AudioManager.STREAM_ALARM, ceil(max * 0.8).toInt(), 0)
      } catch (_: SecurityException) {
        // Alcuni telefoni non lo permettono con Non disturbare: lo dice il volume, che resta basso.
      }
      alarmVolume()
    }
  }

  /** Perché Android ha chiuso l'app le ultime volte: serve a capire i guasti segnalati. */
  private fun lastExits(): List<String> {
    if (Build.VERSION.SDK_INT < 30) return emptyList()
    val names = mapOf(
      ApplicationExitInfo.REASON_CRASH to "crash",
      ApplicationExitInfo.REASON_CRASH_NATIVE to "native crash",
      ApplicationExitInfo.REASON_ANR to "not responding",
      ApplicationExitInfo.REASON_LOW_MEMORY to "low memory",
      ApplicationExitInfo.REASON_SIGNALED to "killed",
      ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE to "too many resources",
      ApplicationExitInfo.REASON_USER_REQUESTED to "closed by user",
      // Android 14: l'app è stata aggiornata.
      16 to "updated"
    )
    val clock = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT)
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val exits = manager.getHistoricalProcessExitReasons(null, 0, 5).map {
      val why = names[it.reason] ?: "reason ${it.reason}"
      // Cosa faceva l'app: chiusa mentre non serviva è normale, chiusa mentre ascoltava è un guasto.
      val doing = it.processStateSummary?.let { b -> String(b) }
      listOfNotNull(
        clock.format(Date(it.timestamp)), why, doing, "importance ${it.importance}", "${it.pss / 1024} MB",
        it.description?.take(80)?.ifBlank { null }
      ).joinToString(", ")
    }
    return exits + listOfNotNull(errorFile(context).takeIf { it.exists() }?.readText())
  }

  /** Scrive accanto al processo cosa sta facendo: Android lo restituisce con il motivo della chiusura. */
  private fun note(context: Context, doing: String) {
    if (Build.VERSION.SDK_INT < 30) return
    (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).setProcessStateSummary(doing.toByteArray())
  }

  /** Volume della sveglia, da 0 a 1. Zero anche con il silenzio totale, che la spegne. */
  private fun alarmVolume(): Double {
    val notifications = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (notifications.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_NONE) return 0.0
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    return audio.getStreamVolume(AudioManager.STREAM_ALARM).toDouble() /
      audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
  }

  /** Indirizzi locali, compreso quello dell'hotspot; esclude rete mobile e VPN. */
  private fun addresses(): List<String> {
    val skip = Regex("^(lo|rmnet|ccmni|pdp|v4-|clat|tun|ppp|dummy|p2p).*")
    return NetworkInterface.getNetworkInterfaces().toList()
      .filter { it.isUp && !skip.matches(it.name) }
      .flatMap { it.inetAddresses.toList() }
      .filterIsInstance<Inet4Address>()
      .mapNotNull { it.hostAddress }
      .distinct()
  }
}

private fun errorFile(context: Context) = File(context.filesDir, "ultimo-errore.txt")

private var keeping = false

/** Se l'app si chiude per un errore, ne resta la prima parte per i dettagli da condividere. Poi si chiude come sempre. */
private fun keepLastError(context: Context) {
  if (keeping) return
  keeping = true
  val file = errorFile(context)
  val before = Thread.getDefaultUncaughtExceptionHandler()
  Thread.setDefaultUncaughtExceptionHandler { thread, error ->
    try {
      file.writeText("${Date()}\n${error.stackTraceToString().take(1500)}")
    } catch (_: Throwable) {
      // Conta solo che la chiusura prosegua.
    }
    before?.uncaughtException(thread, error)
  }
}
