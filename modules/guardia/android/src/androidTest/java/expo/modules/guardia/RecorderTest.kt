package expo.modules.guardia

import android.graphics.Color
import android.media.MediaExtractor
import android.media.MediaFormat
import android.view.Surface
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RecorderTest {
  private val dir = File(InstrumentationRegistry.getInstrumentation().targetContext.cacheDir, "prova-${System.nanoTime()}")
  private val files = CopyOnWriteArrayList<Recorder.Segment>()
  private val recorder = Recorder { files.add(it) }
  private var phase = 0

  /** Microfono e fotocamera finti, a velocità reale: se l'emulatore rallenta, il microfono recupera come quello vero. */
  private fun run(seconds: Double, surface: Surface?) {
    val start = System.nanoTime()
    val end = start + (seconds * 1e9).toLong()
    var sent = 0
    var tick = 0
    while (System.nanoTime() < end) {
      while (sent <= (System.nanoTime() - start) / 10_000_000) {
        val pcm = ByteBuffer.allocate(960).order(ByteOrder.LITTLE_ENDIAN)
        repeat(480) { pcm.putShort((sin(2 * PI * 440 * phase++ / 48000) * 3000).toInt().toShort()) }
        recorder.audio(pcm.array(), 48000)
        sent++
      }
      if (surface != null && tick % 7 == 0) {
        val c = surface.lockHardwareCanvas()
        c.drawColor(Color.rgb(tick % 255, 80, 120))
        surface.unlockCanvasAndPost(c)
        recorder.frameDrawn()
      }
      tick++
      Thread.sleep(10)
    }
  }

  private fun open(): Surface {
    val ready = CountDownLatch(1)
    var s: Surface? = null
    recorder.openVideo(960, 540) { s = it; ready.countDown() }
    assertTrue("codificatore video", ready.await(20, TimeUnit.SECONDS))
    return s!!
  }

  private fun close() {
    val done = CountDownLatch(1)
    recorder.close { done.countDown() }
    assertTrue(done.await(5, TimeUnit.SECONDS))
  }

  private data class Track(val mime: String, val seconds: Double, val samples: Int, val firstKey: Boolean)

  private fun inspect(path: String): List<Track> {
    val x = MediaExtractor().apply { setDataSource(path) }
    return (0 until x.trackCount).map { i ->
      x.selectTrack(i)
      x.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
      val firstKey = x.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
      var n = 0
      var first = -1L
      var last = 0L
      while (x.sampleTrackIndex == i) {
        if (first < 0) first = x.sampleTime
        assertTrue("tempi crescenti", x.sampleTime >= last)
        last = x.sampleTime
        n++
        x.advance()
      }
      x.unselectTrack(i)
      Track(x.getTrackFormat(i).getString(MediaFormat.KEY_MIME)!!, (last - first) / 1e6, n, firstKey)
    }.also { x.release() }
  }

  @Test
  fun soloRumori() {
    recorder.configure(dir.path, "clip", 3000, 2000)
    val s = open()
    run(6.0, s)
    recorder.mark()
    run(1.0, s)
    recorder.mark()
    run(4.0, s)
    assertEquals(1, files.size)
    val f = files[0]
    assertEquals("clip", f.kind)
    assertTrue(f.video)
    val tracks = inspect(f.path)
    assertEquals(2, tracks.size)
    // 3 secondi prima, 1 di rumore, 2 dopo. Prima può essercene un po' di più: si comincia da un fotogramma completo.
    tracks.forEach { assertTrue("$it", it.seconds in 5.3..9.0 && it.firstKey) }
    assertTrue("${f.endMs - f.startMs}", f.endMs - f.startMs in 5300..9000)
    close()
    assertEquals(1, files.size)
  }

  @Test
  fun tuttoConFotocameraCheSiSpegne() {
    recorder.configure(dir.path, "full", 3000, 2000)
    run(2.0, null)
    val s = open()
    run(4.0, s)
    recorder.closeVideo {}
    run(3.0, null)
    close()
    assertEquals("$files", listOf(false, true, false), files.map { it.video })
    files.forEach { f ->
      assertEquals("full", f.kind)
      assertEquals(if (f.video) 2 else 1, inspect(f.path).size)
    }
    // Nessun buco lungo tra un file e l'altro.
    files.zipWithNext { a, b -> assertTrue("${b.startMs - a.endMs}", b.startMs - a.endMs < 2500) }
  }

  @Test
  fun spentoNonScrive() {
    recorder.configure(dir.path, "clip", 3000, 2000)
    recorder.configure(dir.path, "no", 3000, 2000)
    recorder.mark()
    run(2.0, null)
    close()
    assertEquals(0, files.size)
    assertEquals(0, dir.list()?.size ?: 0)
  }
}
