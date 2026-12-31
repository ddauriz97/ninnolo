package expo.modules.guardia

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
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
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin

/**
 * Orologio e allarme, su un thread proprio: funzionano anche se JavaScript si blocca.
 * Tutto lo stato si tocca solo dal thread [handler].
 */
object Watchdog {
  var onTick: (() -> Unit)? = null
  var onAlarm: ((Boolean) -> Unit)? = null

  @Volatile
  var sound = "carillon"

  /** Con il telefono in silenzioso l'allarme vibra soltanto. */
  @Volatile
  var followRinger = false

  private const val TICK_MS = 500L
  private const val RATE = 22050
  private const val START_VOLUME = 0.3f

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
  private var ringing = false
  /** Prove dell'allarme in corso: il battito non le zittisce. */
  private var tests = 0
  private var ringingSince = 0L

  private val loop = object : Runnable {
    override fun run() {
      if (!running) return
      val now = SystemClock.elapsedRealtime()
      if (armed && !ringing && now >= snoozedUntil && now - lastBeat > timeout) ring()
      // Un suono che non è partito si riprova, e riparte se si toglie il silenzioso.
      if (ringing && track == null) startSound()
      swell(now)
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

  /** L'ascolto è finito apposta: da qui il silenzio è voluto. */
  fun disarm() {
    handler.post {
      armed = false
      if (tests == 0) hush()
    }
  }

  fun beat() {
    handler.post {
      lastBeat = SystemClock.elapsedRealtime()
      snoozedUntil = 0
      if (armed && tests == 0) hush()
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
      hush()
      tests++
      ring()
      track?.setVolume(0.8f)
      // Se nel frattempo il collegamento è caduto davvero, l'allarme riparte da solo.
      handler.postDelayed({ if (--tests == 0) hush() }, 4000)
    }
  }

  fun buzz(context: Context) {
    vibrate(context, longArrayOf(0, 400, 150, 400, 150, 400), -1)
  }

  private fun ring() {
    if (ringing) return
    ringing = true
    ringingSince = SystemClock.elapsedRealtime()
    startSound()
    vibrate(app, longArrayOf(0, 200, 1600), 0)
    onAlarm?.invoke(true)
  }

  private fun startSound() {
    val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (followRinger && audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return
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
          setVolume(START_VOLUME)
          play()
        }
    } catch (e: Exception) {
      // Senza suono resta comunque la vibrazione; al prossimo giro si riprova.
      track?.release()
      track = null
    }
  }

  /** Comincia piano e cresce in 20 secondi: non spaventa, ma non si può ignorare. */
  private fun swell(now: Long) {
    if (tests > 0) return
    val grown = START_VOLUME + (1 - START_VOLUME) * (now - ringingSince) / 20_000f
    track?.setVolume(min(1f, grown))
  }

  private fun hush() {
    if (!ringing) return
    ringing = false
    track?.let {
      try {
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    track = null
    vibrator(app).cancel()
    onAlarm?.invoke(false)
  }

  /** Suoni dolci, da carillon: ogni nota è (secondi, frequenza, durata, volume). */
  private fun notes(): Pair<Double, List<DoubleArray>> = when (sound) {
    "dindon" -> 3.0 to listOf(
      doubleArrayOf(0.0, 659.3, 1.2, 1.0),
      doubleArrayOf(0.55, 523.3, 1.6, 0.9)
    )
    "gocce" -> 2.6 to listOf(
      doubleArrayOf(0.0, 880.0, 0.35, 0.8),
      doubleArrayOf(0.22, 1108.7, 0.35, 0.9),
      doubleArrayOf(0.44, 1318.5, 0.5, 1.0)
    )
    else -> 3.6 to listOf(
      doubleArrayOf(0.0, 784.0, 0.9, 0.9),
      doubleArrayOf(0.3, 659.3, 0.9, 0.8),
      doubleArrayOf(0.6, 784.0, 0.9, 0.9),
      doubleArrayOf(0.9, 1046.5, 1.6, 1.0)
    )
  }

  private fun tone(): ShortArray {
    val (seconds, notes) = notes()
    val out = DoubleArray((RATE * seconds).toInt())
    for ((at, freq, length, volume) in notes) {
      val from = (at * RATE).toInt()
      for (i in 0 until min(out.size - from, (length * RATE).toInt())) {
        val t = i / RATE.toDouble()
        val fade = min(1.0, t / 0.008) * exp(-4.5 * t / length)
        val wave = sin(2 * PI * freq * t) + 0.3 * exp(-6 * t) * sin(4 * PI * freq * t)
        out[from + i] += wave * fade * volume
      }
    }
    val top = out.maxOf { abs(it) }
    return ShortArray(out.size) { (out[it] / top * 0.85 * Short.MAX_VALUE).toInt().toShort() }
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
