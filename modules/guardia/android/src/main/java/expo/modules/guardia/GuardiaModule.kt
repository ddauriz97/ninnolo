package expo.modules.guardia

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import android.util.Base64
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.Inet4Address
import java.net.NetworkInterface

class GuardiaModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Guardia")
    Events("onTick", "onAlarm", "onSegment")

    OnCreate {
      Watchdog.onTick = { sendEvent("onTick", emptyMap<String, Any>()) }
      Watchdog.onAlarm = { active -> sendEvent("onAlarm", mapOf("active" to active)) }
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
      Watchdog.onTick = null
      Watchdog.onAlarm = null
    }

    Function("start") { role: String, title: String, text: String ->
      GuardiaService.start(context, role, title, text)
      Watchdog.start(context)
    }

    Function("stop") {
      Watchdog.stop()
      GuardiaService.stop(context)
    }

    Function("arm") { ms: Int -> Watchdog.arm(ms.toLong()) }
    Function("beat") { Watchdog.beat() }
    Function("snooze") { ms: Int -> Watchdog.snooze(ms.toLong()) }
    Function("setSound") { name: String -> Watchdog.sound = name }
    Function("testAlarm") { Watchdog.test(context) }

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
