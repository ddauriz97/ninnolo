package expo.modules.guardia

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/** Cerca sulla rete locale i dispositivi che rispondono su una porta. */
object Finder {
  private const val AT_ONCE = 64

  fun find(context: Context, hosts: List<String>, port: Int, timeoutMs: Int): List<String> {
    stayOnWifi(context)
    val pool = Executors.newFixedThreadPool(AT_ONCE)
    try {
      return pool.invokeAll(hosts.map { Callable { it.takeIf { answers(it, port, timeoutMs) } } })
        .mapNotNull { it.get() }
    } finally {
      pool.shutdown()
    }
  }

  private fun answers(host: String, port: Int, timeoutMs: Int) = try {
    Socket().use { it.connect(InetSocketAddress(host, port), timeoutMs) }
    true
  } catch (_: Exception) {
    false
  }

  /** Come in GuardiaService: una Wi-Fi senza internet perderebbe contro la rete mobile. */
  @Suppress("DEPRECATION")
  private fun stayOnWifi(context: Context) {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    if (manager.boundNetworkForProcess != null) return
    manager.allNetworks
      .firstOrNull {
        manager.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
      }
      ?.let { manager.bindProcessToNetwork(it) }
  }
}
