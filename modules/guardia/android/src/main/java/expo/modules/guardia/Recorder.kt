package expo.modules.guardia

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.max

/**
 * Registra audio e video in file MP4.
 *
 * Il filmato viene compresso di continuo e gli ultimi secondi restano in memoria. Quando
 * comincia un rumore si parte da lì: così il file contiene anche i secondi precedenti.
 * Tutto lo stato si tocca solo dal thread [handler].
 */
class Recorder(private val onSegment: (Segment) -> Unit) {
  data class Segment(
    val path: String,
    val kind: String,
    val startMs: Long,
    val endMs: Long,
    val video: Boolean
  )

  private class Packet(val video: Boolean, val data: ByteArray, val ptsUs: Long, val key: Boolean)

  private val thread = HandlerThread("registra").apply { start() }
  private val handler = Handler(thread.looper)

  private var dir: File? = null
  private var full = false
  private var preUs = 0L
  private var postUs = 0L
  private var markUntilUs = 0L

  private var audio: MediaCodec? = null
  private var audioFormat: MediaFormat? = null
  private var audioRate = 0
  private var audioNextUs = 0L
  private var envelope = 0.0
  private var gain = 1.0

  private var video: MediaCodec? = null
  private var videoFormat: MediaFormat? = null
  private var lastFrameUs = 0L

  private val ring = ArrayDeque<Packet>()
  private var clipWriter: Writer? = null
  private var fullWriter: Writer? = null
  private val info = MediaCodec.BufferInfo()

  // MARK: comandi

  /** `mode`: "no", "clip" (solo rumori) o "full" (tutto, e in più i rumori a parte). */
  fun configure(folder: String, mode: String, preMs: Int, postMs: Int) = handler.post {
    val active = mode != "no"
    preUs = preMs * 1000L
    postUs = postMs * 1000L
    if (full && mode != "full") {
      finish(fullWriter)
      fullWriter = null
    }
    full = mode == "full"
    if (active) {
      dir = File(folder).apply { mkdirs() }
    } else {
      teardown()
    }
  }

  /** C'è rumore adesso: il filmato continua fino a `postMs` dopo l'ultima chiamata. */
  fun mark() = handler.post { markUntilUs = nowUs() + postUs }

  /** Chiude i file aperti e poi avvisa. */
  fun close(done: () -> Unit) = handler.post {
    teardown()
    done()
  }

  fun quit() = thread.quitSafely()

  // MARK: ingresso audio e video

  /** PCM mono a 16 bit. */
  fun audio(pcm: ByteArray, rate: Int) {
    val at = nowUs()
    handler.post { guarded { encodeAudio(pcm, rate, at) } }
  }

  /** Superficie su cui disegnare i fotogrammi, o null se non si registra. */
  fun openVideo(width: Int, height: Int, result: (Surface?) -> Unit) = handler.post {
    closeVideoEncoder()
    var surface: Surface? = null
    if (dir != null) guarded { surface = createVideoEncoder(width, height) }
    result(surface)
  }

  fun closeVideo(done: () -> Unit) = handler.post {
    closeVideoEncoder()
    done()
  }

  fun frameDrawn() = handler.post {
    lastFrameUs = nowUs()
    guarded { drain(true) }
  }

  // MARK: compressione

  private fun createVideoEncoder(width: Int, height: Int): Surface {
    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
      setInteger(MediaFormat.KEY_BIT_RATE, 1_000_000)
      setInteger(MediaFormat.KEY_FRAME_RATE, 15)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
    try {
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      val surface = codec.createInputSurface()
      codec.start()
      video = codec
      lastFrameUs = nowUs()
      return surface
    } catch (e: Exception) {
      codec.release()
      throw e
    }
  }

  private fun closeVideoEncoder() {
    val codec = video ?: return
    guarded { drain(true) }
    // Cambia la composizione del file: quello aperto si chiude, ne comincia uno nuovo.
    finishAll()
    ring.clear()
    video = null
    videoFormat = null
    try {
      codec.stop()
    } catch (_: IllegalStateException) {
    }
    codec.release()
  }

  private fun encodeAudio(pcm: ByteArray, rate: Int, at: Long) {
    if (dir == null || pcm.isEmpty()) return
    if (audio == null || rate != audioRate) {
      if (audio != null) teardownAudio()
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 64_000)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16 * 1024)
      }
      audio = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).apply {
        configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        start()
      }
      audioRate = rate
      audioNextUs = 0
    }
    val durationUs = pcm.size / 2 * 1_000_000L / rate
    val startUs = at - durationUs
    // I tempi seguono i campioni; si riallineano solo se il microfono si è interrotto.
    if (audioNextUs == 0L || abs(startUs - audioNextUs) > 300_000) audioNextUs = max(audioNextUs, startUs)

    amplify(pcm)
    val codec = audio!!
    val index = codec.dequeueInputBuffer(10_000)
    if (index >= 0) {
      codec.getInputBuffer(index)!!.apply {
        clear()
        put(pcm)
      }
      codec.queueInputBuffer(index, 0, pcm.size, audioNextUs, 0)
    }
    audioNextUs += durationUs
    drain(false)
    drain(true)
    update()
  }

  /** Il microfono grezzo è debole: alza piano i suoni lontani, senza distorcere quelli forti. */
  private fun amplify(pcm: ByteArray) {
    val samples = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    val n = samples.limit()
    var peak = 0
    for (i in 0 until n) peak = max(peak, abs(samples.get(i).toInt()))
    envelope = max(peak / 32768.0, envelope * 0.997)
    val target = (0.5 / max(envelope, 0.0625)).coerceIn(1.0, 8.0)
    val from = gain
    // Verso il basso subito, verso l'alto con calma.
    gain = if (target < gain) target else gain + (target - gain) * 0.01
    for (i in 0 until n) {
      val g = from + (gain - from) * i / n
      samples.put(i, (samples.get(i) * g).toInt().coerceIn(-32768, 32767).toShort())
    }
  }

  private fun drain(isVideo: Boolean) {
    val codec = (if (isVideo) video else audio) ?: return
    while (true) {
      val index = codec.dequeueOutputBuffer(info, 0)
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        if (isVideo) videoFormat = codec.outputFormat else audioFormat = codec.outputFormat
        continue
      }
      if (index < 0) return
      val config = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
      if (!config && info.size > 0) {
        val data = ByteArray(info.size)
        codec.getOutputBuffer(index)!!.apply {
          position(info.offset)
          get(data)
        }
        val key = info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0
        accept(Packet(isVideo, data, info.presentationTimeUs, key || !isVideo))
      }
      codec.releaseOutputBuffer(index, false)
    }
  }

  // MARK: file

  private fun accept(p: Packet) {
    ring.addLast(p)
    val oldest = p.ptsUs - preUs - 2_500_000
    while (ring.isNotEmpty() && ring.first().ptsUs < oldest) ring.removeFirst()

    fullWriter?.let {
      val long = p.ptsUs - it.startUs > ROTATE_US
      if (long && p.key && p.video == it.hasVideo) {
        finish(it)
        fullWriter = open("full", p.ptsUs)
      } else {
        it.write(p)
      }
    }
    clipWriter?.write(p)
  }

  private fun update() {
    val now = nowUs()
    val ready = audioFormat != null && (video == null || videoFormat != null)
    // La fotocamera si è accesa: il file con solo audio si chiude e ne comincia uno col video.
    if (ready && video != null) {
      fullWriter?.takeIf { !it.hasVideo }?.let {
        finish(it)
        fullWriter = open("full", it.endUs)
      }
      clipWriter?.takeIf { !it.hasVideo }?.let {
        finish(it)
        clipWriter = open("clip", it.endUs)
      }
    }
    if (full && fullWriter == null && ready) fullWriter = open("full", now - 1_500_000)

    val clip = clipWriter
    if (clip == null) {
      if (now < markUntilUs && ready) clipWriter = open("clip", now - preUs, true)
    } else if (now > markUntilUs || now - clip.startUs > ROTATE_US) {
      finish(clip)
      clipWriter = null
    }
  }

  /**
   * Apre un file e ci mette quello che c'è in memoria da `fromUs` in poi. Con `early` parte dal fotogramma
   * completo precedente: se la fotocamera rallenta, meglio un po' di più che perdere l'inizio del rumore.
   */
  private fun open(kind: String, fromUs: Long, early: Boolean = false): Writer? {
    val hasVideo = video != null
    // Il video si può tagliare solo su un fotogramma completo.
    val first = (if (early) ring.lastOrNull { it.video == hasVideo && it.key && it.ptsUs <= fromUs } else null)
      ?: ring.firstOrNull { it.video == hasVideo && it.key && it.ptsUs >= fromUs }
      ?: ring.lastOrNull { it.video == hasVideo && it.key }
      ?: return null
    val folder = dir ?: return null
    val stamp = wallMs(first.ptsUs)
    return try {
      Writer(File(folder, "$kind-$stamp.mp4"), kind, hasVideo, first.ptsUs).also { w ->
        ring.forEach { if (it.ptsUs >= first.ptsUs) w.write(it) }
      }
    } catch (e: Exception) {
      Log.e(TAG, "Non riesco ad aprire il file", e)
      null
    }
  }

  private fun finish(w: Writer?) {
    w ?: return
    if (w.finish()) {
      onSegment(Segment(w.file.path, w.kind, wallMs(w.startUs), wallMs(w.endUs), w.hasVideo))
    }
  }

  private fun finishAll() {
    finish(clipWriter)
    clipWriter = null
    finish(fullWriter)
    fullWriter = null
  }

  private fun teardownAudio() {
    finishAll()
    ring.clear()
    audio?.let {
      try {
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    audio = null
    audioFormat = null
  }

  /** La compressione video resta aperta finché chi ci disegna sopra non si stacca. */
  private fun teardown() {
    guarded {
      drain(false)
      drain(true)
    }
    teardownAudio()
    markUntilUs = 0
    dir = null
  }

  /** Un errore nel registratore non deve mai fermare l'ascolto. */
  private fun guarded(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      Log.e(TAG, "Registrazione", e)
    }
  }

  private inner class Writer(val file: File, val kind: String, val hasVideo: Boolean, val startUs: Long) {
    var endUs = startUs
    private val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    private val audioTrack = muxer.addTrack(audioFormat!!)
    private val videoTrack = if (hasVideo) muxer.addTrack(videoFormat!!) else -1
    private val last = longArrayOf(-1, -1)
    private var broken = false

    init {
      muxer.start()
    }

    fun write(p: Packet) {
      if (broken || p.ptsUs < startUs || (p.video && !hasVideo)) return
      val slot = if (p.video) 1 else 0
      val pts = max(p.ptsUs - startUs, last[slot] + 1)
      last[slot] = pts
      val i = MediaCodec.BufferInfo()
      i.set(0, p.data.size, pts, if (p.key && p.video) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
      try {
        muxer.writeSampleData(if (p.video) videoTrack else audioTrack, ByteBuffer.wrap(p.data), i)
        endUs = max(endUs, startUs + pts)
      } catch (e: Exception) {
        // Per esempio memoria piena.
        Log.e(TAG, "Scrittura", e)
        broken = true
      }
    }

    fun finish(): Boolean {
      val ok = try {
        muxer.stop()
        // I ritagli minuscoli tra una fotocamera e l'altra non servono a nessuno.
        endUs - startUs > 1_000_000 && last[0] >= 0 && (!hasVideo || last[1] >= 0)
      } catch (e: Exception) {
        false
      }
      try {
        muxer.release()
      } catch (_: Exception) {
      }
      if (!ok) file.delete()
      return ok
    }
  }

  companion object {
    private const val TAG = "Ninnolo"
    private const val ROTATE_US = 5 * 60 * 1_000_000L

    fun nowUs() = System.nanoTime() / 1000

    private fun wallMs(us: Long) = System.currentTimeMillis() - (nowUs() - us) / 1000
  }
}
