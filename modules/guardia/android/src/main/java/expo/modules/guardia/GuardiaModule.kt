package expo.modules.guardia

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.NetworkInterface

class GuardiaModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Guardia")
    Events("onTick", "onAlarm")

    OnCreate {
      Watchdog.onTick = { sendEvent("onTick", emptyMap<String, Any>()) }
      Watchdog.onAlarm = { active -> sendEvent("onAlarm", mapOf("active" to active)) }
    }

    OnDestroy {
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
    Function("testAlarm") { Watchdog.test(context) }
    Function("buzz") { Watchdog.buzz(context) }
    Function("getAddresses") { addresses() }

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
