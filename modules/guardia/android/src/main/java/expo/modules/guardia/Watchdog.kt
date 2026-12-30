package expo.modules.guardia

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/**
 * Orologio e allarme, su un thread proprio: funzionano anche se JavaScript si blocca.
 * Tutto lo stato si tocca solo dal thread [handler].
 */
object Watchdog {
  var onTick: (() -> Unit)? = null
  var onAlarm: ((Boolean) -> Unit)? = null

  private const val TICK_MS = 500L
  private const val RATE = 22050

  private val handler: Handler by lazy {
    Handler(HandlerThread("guardia").apply { start() }.looper)
  }
  private lateinit var app: Context
  private var running = false
  private var armed = false
  private var timeout = 0L
  private var lastBeat = 0L
  private var snoozedUntil = 0L
  private var track: AudioTrack? = null

  private val loop = object : Runnable {
    override fun run() {
      if (!running) return
      val now = SystemClock.elapsedRealtime()
      if (armed && track == null && now >= snoozedUntil && now - lastBeat > timeout) ring()
      onTick?.invoke()
      handler.postDelayed(this, TICK_MS)
    }
  }

  fun start(context: Context) {
    app = context.applicationContext
    handler.post {
      if (running) return@post
      running = true
      armed = false
      handler.post(loop)
    }
  }

  fun stop() {
    handler.post {
      running = false
      armed = false
      handler.removeCallbacks(loop)
      hush()
    }
  }

  fun arm(ms: Long) {
    handler.post {
      timeout = ms
      lastBeat = SystemClock.elapsedRealtime()
      snoozedUntil = 0
      armed = true
    }
  }

  fun beat() {
    handler.post {
      lastBeat = SystemClock.elapsedRealtime()
      snoozedUntil = 0
      if (armed) hush()
    }
  }

  fun snooze(ms: Long) {
    handler.post {
      snoozedUntil = SystemClock.elapsedRealtime() + ms
      hush()
    }
  }

  fun test(context: Context) {
    app = context.applicationContext
    handler.post {
      ring()
      handler.postDelayed({ if (!armed) hush() }, 3000)
    }
  }

  fun buzz(context: Context) {
    vibrate(context, longArrayOf(0, 400, 150, 400, 150, 400), -1)
  }

  private fun ring() {
    if (track != null) return
    try {
      val pcm = tone()
      track = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()
        )
        .setTransferMode(AudioTrack.MODE_STATIC)
        .setBufferSizeInBytes(pcm.size * 2)
        .build()
        .apply {
          write(pcm, 0, pcm.size)
          setLoopPoints(0, pcm.size, -1)
          play()
        }
    } catch (e: Exception) {
      // Senza suono resta comunque la vibrazione; al prossimo giro si riprova.
      track?.release()
      track = null
    }
    vibrate(app, longArrayOf(0, 600, 400), 0)
    onAlarm?.invoke(true)
  }

  private fun hush() {
    val t = track ?: return
    track = null
    try {
      t.stop()
    } catch (_: IllegalStateException) {
    }
    t.release()
    vibrator(app).cancel()
    onAlarm?.invoke(false)
  }

  /** Due note alternate per un secondo. */
  private fun tone(): ShortArray {
    val half = RATE / 2
    return ShortArray(RATE) { i ->
      val freq = if (i < half) 880.0 else 1174.7
      val pos = i % half
      val edge = min(1.0, min(pos, half - 1 - pos) / 300.0)
      (sin(2 * PI * freq * pos / RATE) * edge * 0.9 * Short.MAX_VALUE).toInt().toShort()
    }
  }

  /** Con uso "sveglia", altrimenti Android blocca la vibrazione delle app in background. */
  @Suppress("DEPRECATION")
  private fun vibrate(context: Context, pattern: LongArray, repeat: Int) {
    val v = vibrator(context)
    if (Build.VERSION.SDK_INT >= 33) {
      v.vibrate(
        VibrationEffect.createWaveform(pattern, repeat),
        VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM)
      )
      return
    }
    val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
    if (Build.VERSION.SDK_INT >= 26) {
      v.vibrate(VibrationEffect.createWaveform(pattern, repeat), attributes)
    } else {
      v.vibrate(pattern, repeat, attributes)
    }
  }

  @Suppress("DEPRECATION")
  private fun vibrator(context: Context): Vibrator =
    if (Build.VERSION.SDK_INT >= 31) {
      (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    } else {
      context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
}
