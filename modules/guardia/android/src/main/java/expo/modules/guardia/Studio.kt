package expo.modules.guardia

import android.os.Handler
import android.os.Looper
import android.view.Surface
import com.oney.WebRTCModule.EglUtils
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessor
import org.webrtc.EglBase
import org.webrtc.EglRenderer
import org.webrtc.GlRectDrawer
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoFrame
import org.webrtc.audio.JavaAudioDeviceModule
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Collega microfono e fotocamera di WebRTC a zoom, livelli e registratore. */
object Studio : JavaAudioDeviceModule.SamplesReadyCallback {
  var onSegment: ((Recorder.Segment) -> Unit)? = null

  @Volatile
  var zoom = 1f

  /** Cresce a ogni cambio di modalità: dice al video di riaprire il registratore. */
  @Volatile
  var generation = 0

  @Volatile
  var recording = false
    private set

  val recorder = Recorder { segment -> onSegment?.invoke(segment) }

  private val levels = ArrayDeque<Double>()
  private var peak = 0
  private var counted = 0

  fun configure(folder: String, mode: String, preMs: Int, postMs: Int) {
    recorder.configure(folder, mode, preMs, postMs)
    val on = mode != "no"
    if (on != recording) {
      recording = on
      generation++
    }
  }

  /** Aspetta la chiusura dei file, così l'ultimo filmato entra nell'elenco. */
  fun finish() {
    recording = false
    generation++
    val closed = CountDownLatch(1)
    recorder.close { closed.countDown() }
    closed.await(3, TimeUnit.SECONDS)
  }

  private var motion = -1.0

  /** Parte dell'immagine cambiata dall'ultima chiamata, da 0 a 1; negativa se la fotocamera è spenta. */
  fun takeMotion(): Double = synchronized(levels) { motion.also { motion = -1.0 } }

  fun moved(share: Double) = synchronized(levels) { motion = max(motion, share) }

  fun takeLevels(): List<Double> = synchronized(levels) {
    levels.toList().also { levels.clear() }
  }

  /** Arriva dal thread del microfono ogni 10 millisecondi. */
  override fun onWebRtcAudioRecordSamplesReady(samples: JavaAudioDeviceModule.AudioSamples) {
    val data = samples.data
    val pcm = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    val channels = max(1, samples.channelCount)
    for (i in 0 until pcm.limit()) peak = max(peak, abs(pcm.get(i).toInt()))
    counted += pcm.limit() / channels
    if (counted >= samples.sampleRate / 4) {
      synchronized(levels) {
        levels.addLast(peak / 32768.0)
        while (levels.size > 8) levels.removeFirst()
      }
      peak = 0
      counted = 0
    }
    Ear.audio(pcm, samples.sampleRate, channels)
    if (!recording) return
    if (channels == 1) {
      recorder.audio(data.copyOf(), samples.sampleRate)
    } else {
      val mono = ByteBuffer.allocate(pcm.limit() / channels * 2).order(ByteOrder.LITTLE_ENDIAN)
      for (i in 0 until pcm.limit() step channels) mono.putShort(pcm.get(i))
      recorder.audio(mono.array(), samples.sampleRate)
    }
  }
}

/** Passaggio obbligato di ogni fotogramma: ritaglia per lo zoom e ne dà una copia al registratore. */
class Lens : VideoFrameProcessor {
  private var zoom = 1f
  private var renderer: EglRenderer? = null
  private var surface: Surface? = null
  /** Chiusura e apertura avvengono su altri thread: una alla volta. */
  @Volatile
  private var opening = false
  private var closed = false
  private var generation = -1
  private var shape = 0 to 0
  private val main = Handler(Looper.getMainLooper())

  override fun process(frame: VideoFrame, textureHelper: SurfaceTextureHelper): VideoFrame {
    // Si avvicina un po' a ogni fotogramma: lo zoom scorre invece di saltare.
    val target = Studio.zoom
    zoom = if (abs(target - zoom) < 0.01f) target else zoom + (target - zoom) * 0.3f

    val source = frame.buffer
    val cropW = even(source.width / zoom)
    val cropH = even(source.height / zoom)
    val scale = min(1f, LONG_SIDE / max(source.width, source.height).toFloat())
    val outW = even(source.width * scale)
    val outH = even(source.height * scale)
    val buffer = source.cropAndScale(
      (source.width - cropW) / 2, (source.height - cropH) / 2, cropW, cropH, outW, outH
    )
    val result = VideoFrame(buffer, frame.rotation, frame.timestampNs)
    record(result)
    watch(result)
    return result
  }

  private var seenAt = 0L
  private var seen: FloatArray? = null

  /** Due volte al secondo confronta una miniatura con quella di prima. */
  private fun watch(frame: VideoFrame) {
    val now = System.nanoTime() / 1_000_000
    if (now - seenAt < 480) return
    seenAt = now
    val small = frame.buffer.cropAndScale(0, 0, frame.buffer.width, frame.buffer.height, GRID_W * 4, GRID_H * 4)
    val i420 = small.toI420()
    small.release()
    if (i420 == null) return
    val y = i420.dataY
    val stride = i420.strideY
    val cells = FloatArray(GRID_W * GRID_H)
    for (row in 0 until GRID_H * 4) for (col in 0 until GRID_W * 4) {
      cells[row / 4 * GRID_W + col / 4] += (y.get(row * stride + col).toInt() and 0xff) / 16f
    }
    i420.release()
    val before = seen
    seen = cells
    if (before != null) Studio.moved(Motion.share(before, cells))
  }

  override fun release() {
    synchronized(this) { closed = true }
    closeRecording {}
  }

  private fun record(frame: VideoFrame) {
    val now = frame.rotatedWidth to frame.rotatedHeight
    if (Studio.generation != generation || now != shape) {
      if (opening) return
      opening = true
      generation = Studio.generation
      shape = now
      val on = Studio.recording
      closeRecording { if (on) openRecording(now.first, now.second) else opening = false }
    }
    val target = synchronized(this) { renderer } ?: return
    // Tempo nostro: quello della fotocamera cambia da un telefono all'altro.
    val copy = VideoFrame(frame.buffer.apply { retain() }, frame.rotation, System.nanoTime())
    target.onFrame(copy)
    copy.release()
    Studio.recorder.frameDrawn()
  }

  private fun openRecording(width: Int, height: Int) {
    Studio.recorder.openVideo(width, height) { input ->
      if (input != null) {
        val r = EglRenderer("registra")
        r.init(EglUtils.getRootEglBaseContext(), EglBase.CONFIG_RECORDABLE, GlRectDrawer(), true)
        r.createEglSurface(input)
        val late = synchronized(this) {
          if (!closed) {
            renderer = r
            surface = input
          }
          closed
        }
        if (late) {
          r.release()
          Studio.recorder.closeVideo { input.release() }
        }
      }
      opening = false
    }
  }

  private fun closeRecording(then: () -> Unit) {
    val (r, s) = synchronized(this) {
      val pair = renderer to surface
      renderer = null
      surface = null
      pair
    }
    if (r == null) return then()
    r.releaseEglSurface {
      main.post { r.release() }
      Studio.recorder.closeVideo {
        s?.release()
        then()
      }
    }
  }

  private fun even(v: Float) = max(2, (v / 2).toInt() * 2)

  private companion object {
    const val GRID_W = 40
    const val GRID_H = 24
    const val LONG_SIDE = 1280f
  }
}

object Motion {
  /** Quanto deve cambiare un riquadro, su 255: più del disturbo di una stanza poco illuminata. */
  private const val CHANGE = 9f

  /** Parte dei riquadri cambiati. Un cambio di luce uguale dappertutto non è un movimento. */
  fun share(before: FloatArray, now: FloatArray): Double {
    val change = FloatArray(now.size) { now[it] - before[it] }
    val common = change.sorted()[change.size / 2]
    return change.count { abs(it - common) > CHANGE }.toDouble() / change.size
  }
}
