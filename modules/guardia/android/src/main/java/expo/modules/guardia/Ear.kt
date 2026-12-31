package expo.modules.guardia

import android.content.Context
import android.os.SystemClock
import android.util.Log
import org.tensorflow.lite.Interpreter
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.ShortBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.max

/**
 * Riconosce il pianto con YAMNet (Google, licenza Apache 2.0), tutto sul telefono.
 * Lavora solo quando c'è rumore: nel silenzio non consuma nulla.
 */
object Ear {
  private const val WINDOW = 15600
  private const val STEP = 8000
  private const val CLASSES = 521
  /** Pianto, pianto di neonato, piagnucolio, lamento. */
  private val CRIES = 19..22
  private const val QUIET = 0.01f
  /** Una risposta più vecchia di così non dice niente del rumore di adesso. */
  private const val FRESH_MS = 2500L

  private val worker = Executors.newSingleThreadExecutor()
  private val busy = AtomicBoolean(false)
  private var model: Interpreter? = null

  @Volatile
  private var ready = false

  /** Ultime risposte: istante e punteggio. */
  private val answers = ArrayDeque<Pair<Long, Float>>()

  // Si toccano solo dal thread del microfono.
  private val ring = FloatArray(WINDOW)
  private var at = 0
  private var fresh = 0
  private var sum = 0f
  private var count = 0
  private var phase = 0

  fun open(context: Context) {
    val app = context.applicationContext
    worker.execute {
      if (model != null) {
        ready = true
        return@execute
      }
      try {
        val bytes = app.assets.open("yamnet.tflite").use { it.readBytes() }
        val buffer = ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder())
        buffer.put(bytes)
        buffer.rewind()
        model = Interpreter(buffer, Interpreter.Options().setNumThreads(1))
        ready = true
      } catch (e: Throwable) {
        // Senza riconoscimento ogni rumore avvisa, come prima.
        Log.w("Ninnolo", "riconoscimento del pianto non disponibile", e)
      }
    }
  }

  fun close() {
    ready = false
    synchronized(answers) { answers.clear() }
  }

  /** Da 0 a 1; negativo se questo telefono non sa riconoscerlo. */
  fun score(): Double {
    if (!ready) return -1.0
    val since = SystemClock.elapsedRealtime() - FRESH_MS
    return synchronized(answers) {
      while (answers.isNotEmpty() && answers.first().first < since) answers.removeFirst()
      (answers.maxOfOrNull { it.second } ?: 0f).toDouble()
    }
  }

  /** Dal microfono: riduce a 16 kHz facendo la media dei campioni vicini. */
  fun audio(pcm: ShortBuffer, rate: Int, channels: Int) {
    if (!ready) return
    for (i in 0 until pcm.limit() step channels) {
      sum += pcm.get(i)
      count++
      phase += 16000
      if (phase < rate) continue
      phase -= rate
      ring[at] = sum / count / 32768f
      at = (at + 1) % WINDOW
      fresh++
      sum = 0f
      count = 0
    }
    if (fresh < STEP) return
    fresh = 0
    var top = 0f
    for (v in ring) top = max(top, abs(v))
    if (top < QUIET || !busy.compareAndSet(false, true)) return
    val input = ByteBuffer.allocateDirect(WINDOW * 4).order(ByteOrder.nativeOrder())
    for (i in 0 until WINDOW) input.putFloat(ring[(at + i) % WINDOW])
    input.rewind()
    worker.execute {
      try {
        val score = listen(input)
        synchronized(answers) { answers.addLast(SystemClock.elapsedRealtime() to score) }
      } catch (e: Throwable) {
        Log.w("Ninnolo", "riconoscimento del pianto fermato", e)
        ready = false
      } finally {
        busy.set(false)
      }
    }
  }

  private fun listen(input: ByteBuffer): Float {
    val out = Array(1) { FloatArray(CLASSES) }
    model!!.run(input, out)
    return CRIES.maxOf { out[0][it] }
  }

  /** Per le prove: il punteggio di un secondo circa di audio a 16 kHz. */
  fun scoreOf(samples: FloatArray): Float {
    val input = ByteBuffer.allocateDirect(WINDOW * 4).order(ByteOrder.nativeOrder())
    for (i in 0 until WINDOW) input.putFloat(samples.getOrElse(i) { 0f })
    input.rewind()
    return worker.submit<Float> { listen(input) }.get()
  }
}
