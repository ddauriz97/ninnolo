package expo.modules.guardia

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.SystemClock
import android.util.Base64
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Suoni nella stanza (ninna nanna e voce del genitore) e microfono del genitore.
 * Sempre 16 kHz, mono, 16 bit, a blocchi di un decimo di secondo.
 */
object Voice {
  /** Audio dal microfono del genitore, mentre tiene premuto o registra. */
  var onCapture: ((pcm: String, level: Double) -> Unit)? = null

  private const val RATE = 16000
  private const val BLOCK = RATE / 10
  /** Durante la musica il volume del telefono è sempre questo: né un sussurro né uno spavento. */
  private const val VOLUME = 0.6
  /** Il suono di un blocco si sente, e torna nel microfono, entro questo tempo. */
  private const val HEARD_MS = 1300L

  private val lock = Object()
  private var player: Thread? = null
  private var song: ShortArray? = null
  private var songAt = 0
  private var gain = 0f
  private var target = 0f
  private val speech = ArrayDeque<ShortArray>()
  private val played = ArrayDeque<Pair<Long, Double>>()

  @Volatile
  private var capturing = false

  /** Suona il file in ciclo; richiamandolo cambia brano o volume. */
  fun play(context: Context, path: String, volume: Float) {
    val pcm = read(path)
    synchronized(lock) {
      if (song == null) gain = 0f
      song = pcm
      songAt = 0
      target = volume
      startPlayer(context)
    }
  }

  fun setVolume(volume: Float) = synchronized(lock) { if (song != null && target > 0) target = volume }

  /** Sfuma e si ferma. */
  fun hush() = synchronized(lock) { target = 0f }

  /** Voce in diretta. Se si accumula un ritardo si salta al presente. */
  fun say(context: Context, data: String) {
    val pcm = shorts(Base64.decode(data, Base64.DEFAULT))
    synchronized(lock) {
      for (from in pcm.indices step BLOCK) speech.addLast(pcm.copyOfRange(from, min(pcm.size, from + BLOCK)))
      while (speech.size > 10) speech.removeFirst()
      startPlayer(context)
    }
  }

  /** Il suono più forte uscito da questo telefono poco fa, da 0 a 1. */
  fun level(): Double = synchronized(played) {
    val since = SystemClock.elapsedRealtime() - HEARD_MS
    while (played.isNotEmpty() && played.first().first < since) played.removeFirst()
    played.maxOfOrNull { it.second } ?: 0.0
  }

  fun stop() {
    capturing = false
    synchronized(lock) {
      song = null
      speech.clear()
    }
  }

  private fun startPlayer(context: Context) {
    if (player != null) return
    val app = context.applicationContext
    player = thread(name = "suoni") {
      try {
        run(app)
      } catch (_: Exception) {
        // Senza suono il monitor continua: è solo un aiuto in più.
        synchronized(lock) {
          song = null
          speech.clear()
          player = null
        }
      }
    }
  }

  private fun run(app: Context) {
    val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val before = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
    val steps = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    volume(audio, (steps * VOLUME).roundToInt())
    val track = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()
      )
      .setTransferMode(AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(
        max(BLOCK * 2 * 3, AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT))
      )
      .build()
    try {
      track.play()
      // Dopo l'ultima parola si aspetta un po': tra un blocco e l'altro c'è la rete.
      var idle = 0
      val out = ShortArray(BLOCK)
      while (true) {
        val more = synchronized(lock) {
          val busy = mix(out)
          idle = if (busy) 0 else idle + 1
          if (idle > 10) player = null
          idle <= 10
        }
        if (!more) break
        val top = out.maxOf { abs(it.toInt()) } / 32768.0
        synchronized(played) { played.addLast(SystemClock.elapsedRealtime() to top) }
        if (track.write(out, 0, out.size) < 0) throw IllegalStateException("audio")
      }
    } finally {
      track.release()
      volume(audio, before)
    }
  }

  /** Un blocco di musica e voce insieme. Falso se non c'è niente da suonare. */
  private fun mix(out: ShortArray): Boolean {
    val words = speech.removeFirstOrNull()
    val music = song
    out.fill(0)
    if (music != null) {
      // Mentre parla qualcuno la musica si abbassa.
      val goal = if (words != null) target * 0.25f else target
      for (i in out.indices) {
        // Da zero al massimo in circa tre secondi, e lo stesso per spegnersi.
        gain += ((goal - gain).coerceIn(-1f, 1f)) / (RATE * 0.8f)
        out[i] = (music[songAt] * gain).toInt().toShort()
        songAt = (songAt + 1) % music.size
      }
      if (target == 0f && gain < 0.004f) song = null
    }
    if (words != null) {
      for (i in words.indices) {
        out[i] = (out[i] + words[i]).coerceIn(-32767, 32767).toShort()
      }
    }
    return words != null || music != null
  }

  private fun volume(audio: AudioManager, v: Int) {
    try {
      audio.setStreamVolume(AudioManager.STREAM_MUSIC, v, 0)
    } catch (_: SecurityException) {
      // Con Non disturbare alcuni telefoni non lo permettono.
    }
  }

  /** Accende o spegne il microfono del genitore. Falso se è occupato o manca il permesso. */
  fun capture(on: Boolean): Boolean {
    capturing = false
    if (!on) return true
    val record = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE,
        AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
        max(BLOCK * 8, AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT))
      )
    } catch (_: Exception) {
      return false
    }
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      return false
    }
    try {
      record.startRecording()
    } catch (_: IllegalStateException) {
      record.release()
      return false
    }
    // Ogni accensione ha il suo segno: una vecchia non resta viva se se ne apre subito un'altra.
    val mine = Any()
    owner = mine
    capturing = true
    thread(name = "voce") {
      val block = ShortArray(BLOCK)
      while (capturing && owner === mine) {
        val n = record.read(block, 0, BLOCK)
        if (n <= 0) break
        val bytes = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN)
        var top = 0
        for (i in 0 until n) {
          bytes.putShort(block[i])
          top = max(top, abs(block[i].toInt()))
        }
        onCapture?.invoke(Base64.encodeToString(bytes.array(), Base64.NO_WRAP), top / 32768.0)
      }
      record.stop()
      record.release()
    }
    return true
  }

  @Volatile
  private var owner: Any? = null

  private fun read(path: String): ShortArray {
    val bytes = File(path).readBytes()
    // I suoni dell'app sono WAV con l'intestazione minima; la voce è audio nudo.
    val wav = bytes.size > 44 && String(bytes, 0, 4, Charsets.US_ASCII) == "RIFF"
    val pcm = shorts(if (wav) bytes.copyOfRange(44, bytes.size) else bytes)
    require(pcm.isNotEmpty())
    return pcm
  }

  private fun shorts(bytes: ByteArray) = ShortArray(bytes.size / 2).also {
    ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(it)
  }
}
