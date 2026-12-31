package expo.modules.guardia

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/** Tiene attivi app, processore e Wi-Fi mentre lo schermo è spento. */
class GuardiaService : Service() {
  private var wake: PowerManager.WakeLock? = null
  private var wifi: WifiManager.WifiLock? = null
  private var network: ConnectivityManager.NetworkCallback? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null) {
      // Android ha chiuso l'app e ora riavvia solo il servizio: il monitor non c'è più.
      warnClosed(this, insist = true)
      stopSelf()
      return START_NOT_STICKY
    }
    val baby = intent.getStringExtra("role") == "baby"
    createChannels(this)
    val type = when {
      Build.VERSION.SDK_INT < 30 -> 0
      baby -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      else -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    }
    val notification = NotificationCompat.Builder(this, CHANNEL_ACTIVE)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(intent.getStringExtra("title"))
      .setContentText(intent.getStringExtra("text"))
      .setContentIntent(openApp(this))
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_SERVICE)
      .build()
    ServiceCompat.startForeground(this, ID_ACTIVE, notification, type)
    acquire()
    return START_STICKY
  }

  /** L'utente ha tolto l'app dalle recenti: si avvisa, perché l'ascolto finisce qui. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    Watchdog.stop()
    warnClosed(this, insist = false)
    stopSelf()
  }

  override fun onDestroy() {
    network?.let { connectivity().unregisterNetworkCallback(it) }
    connectivity().bindProcessToNetwork(null)
    wifi?.takeIf { it.isHeld }?.release()
    wake?.takeIf { it.isHeld }?.release()
    super.onDestroy()
  }

  private fun acquire() {
    if (wake != null) return
    wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ninnolo:ascolto")
      .apply { acquire(24 * 60 * 60 * 1000L) }

    @Suppress("DEPRECATION")
    val mode = if (Build.VERSION.SDK_INT >= 29) {
      WifiManager.WIFI_MODE_FULL_LOW_LATENCY
    } else {
      WifiManager.WIFI_MODE_FULL_HIGH_PERF
    }
    wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
      .createWifiLock(mode, "ninnolo:ascolto")
      .apply { acquire() }

    // Se la Wi-Fi non ha internet, Android manderebbe il traffico sulla rete mobile e
    // l'altro telefono non si troverebbe. Così si resta sulla Wi-Fi in ogni caso.
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(n: Network) {
        connectivity().bindProcessToNetwork(n)
      }

      override fun onLost(n: Network) {
        if (connectivity().boundNetworkForProcess == n) connectivity().bindProcessToNetwork(null)
      }
    }
    network = callback
    connectivity().registerNetworkCallback(
      NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(),
      callback
    )
  }

  private fun connectivity() =
    getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

  companion object {
    private const val CHANNEL_ACTIVE = "ascolto"
    /** Seguito dal suono: Android non lo lascia cambiare a un canale che esiste già. */
    private const val CHANNEL_CLOSED = "interrotto"
    private const val QUIET = "muto"
    private const val ID_ACTIVE = 1
    private const val ID_CLOSED = 2
    private const val CHANNEL_NOISE = "rumori"
    private const val ID_NOISE = 3

    fun start(context: Context, role: String, title: String, text: String) {
      clearClosed(context)
      remember(context) { putString("role", role).putBoolean("listening", false) }
      val intent = Intent(context, GuardiaService::class.java)
        .putExtra("role", role)
        .putExtra("title", title)
        .putExtra("text", text)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
      else context.startService(intent)
    }

    fun stop(context: Context) {
      clearNotice(context)
      setListening(context, false)
      context.stopService(Intent(context, GuardiaService::class.java))
    }

    /**
     * Un rumore nella stanza. Sul telefono non suona e non vibra, perché lo fa già l'ascolto;
     * arriva anche all'orologio, che vibra per conto suo.
     */
    fun notice(context: Context, channel: String, title: String, text: String) {
      if (Build.VERSION.SDK_INT >= 26) {
        notifications(context).createNotificationChannel(
          NotificationChannel(CHANNEL_NOISE, channel, NotificationManager.IMPORTANCE_HIGH)
            .apply {
              setSound(null, null)
              enableVibration(false)
            }
        )
      }
      notifications(context).notify(
        ID_NOISE,
        NotificationCompat.Builder(context, CHANNEL_NOISE)
          .setSmallIcon(context.applicationInfo.icon)
          .setContentTitle(title)
          .setContentText(text)
          .setContentIntent(openApp(context))
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setCategory(Notification.CATEGORY_EVENT)
          .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
          .setAutoCancel(true)
          .build()
      )
    }

    fun clearNotice(context: Context) = notifications(context).cancel(ID_NOISE)

    fun clearClosed(context: Context) = notifications(context).cancel(ID_CLOSED)

    /**
     * Chi riapre Ninnolo ha già visto. Se però è Android a riaprirla da solo, subito dopo averla chiusa,
     * l'avviso resta: nessuno sta più ascoltando.
     */
    fun clearSeen(context: Context) {
      val posted = notifications(context).activeNotifications.firstOrNull { it.id == ID_CLOSED } ?: return
      if (System.currentTimeMillis() - posted.postTime > 5000) clearClosed(context)
    }

    /** Quello che serve all'avviso di chiusura, quando l'app non c'è più. */
    private fun memory(context: Context) = context.getSharedPreferences("guardia", Context.MODE_PRIVATE)
    private fun remember(context: Context, write: SharedPreferences.Editor.() -> Unit) =
      memory(context).edit().apply(write).apply()

    fun setSound(context: Context, name: String) = remember(context) { putString("sound", name) }
    fun setFollowRinger(context: Context, on: Boolean) = remember(context) { putBoolean("followRinger", on) }
    /** Vero mentre il genitore ascolta davvero: solo allora una chiusura è un guasto. */
    fun setListening(context: Context, on: Boolean) = remember(context) { putBoolean("listening", on) }

    private fun notifications(context: Context) =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun openApp(context: Context): PendingIntent? =
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
      }

    private fun createChannels(context: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      // Fino alla build 16 suonava la sveglia del telefono.
      notifications(context).deleteNotificationChannel(CHANNEL_CLOSED)
      notifications(context).createNotificationChannel(
        NotificationChannel(CHANNEL_ACTIVE, context.getString(R.string.monitor_active), NotificationManager.IMPORTANCE_LOW)
      )
    }

    /** Il suono scelto in Ninnolo, non la suoneria della sveglia del telefono. */
    private fun closedChannel(context: Context, sound: String): String {
      val id = "$CHANNEL_CLOSED-$sound"
      if (Build.VERSION.SDK_INT < 26) return id
      val all = notifications(context)
      all.notificationChannels
        .filter { it.id.startsWith(CHANNEL_CLOSED) && it.id != id }
        .forEach { all.deleteNotificationChannel(it.id) }
      all.createNotificationChannel(
        NotificationChannel(id, context.getString(R.string.monitor_closed), NotificationManager.IMPORTANCE_HIGH)
          .apply {
            enableVibration(true)
            setSound(
              if (sound == QUIET) null else soundUri(context, sound),
              AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
            )
          }
      )
      return id
    }

    /** Per nome: il numero della risorsa cambia da una versione all'altra. */
    private fun soundUri(context: Context, sound: String): Uri =
      Uri.parse("android.resource://${context.packageName}/raw/allarme_$sound")

    /** `insist`: l'app si è chiusa da sola, quindi il suono continua finché non lo si ferma. */
    private fun warnClosed(context: Context, insist: Boolean) {
      val memory = memory(context)
      val baby = memory.getString("role", null) == "baby"
      if (!baby && !memory.getBoolean("listening", false)) return
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val buzzOnly = memory.getBoolean("followRinger", false) && audio.ringerMode != AudioManager.RINGER_MODE_NORMAL
      val sound = if (buzzOnly) QUIET else memory.getString("sound", null) ?: "carillon"
      val builder =
        // Accanto alla culla non si suona: l'allarme parte sul telefono del genitore.
        if (baby) {
          createChannels(context)
          NotificationCompat.Builder(context, CHANNEL_ACTIVE)
        } else {
          NotificationCompat.Builder(context, closedChannel(context, sound))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(Notification.CATEGORY_ALARM)
            .apply { if (Build.VERSION.SDK_INT < 26 && !buzzOnly) setSound(soundUri(context, sound), AudioManager.STREAM_ALARM) }
        }
      val notification = builder
        .setSmallIcon(context.applicationInfo.icon)
        .setContentTitle(context.getString(R.string.monitor_closed))
        .setContentText(context.getString(R.string.monitor_closed_hint))
        .setContentIntent(openApp(context))
        .setAutoCancel(true)
        .build()
      if (insist && !baby) notification.flags = notification.flags or Notification.FLAG_INSISTENT
      notifications(context).notify(ID_CLOSED, notification)
    }
  }
}
