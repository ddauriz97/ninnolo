package expo.modules.guardia

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RoomTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test
  fun ilModelloDelPiantoGira() {
    Ear.open(context)
    val end = SystemClock.elapsedRealtime() + 15000
    while (Ear.score() < 0 && SystemClock.elapsedRealtime() < end) Thread.sleep(50)
    assertTrue("modello non caricato", Ear.score() >= 0)
    val tone = FloatArray(15600) { (sin(2 * PI * 440 * it / 16000) * 0.3).toFloat() }
    val at = SystemClock.elapsedRealtime()
    val score = Ear.scoreOf(tone)
    println("nota ${score}, ${SystemClock.elapsedRealtime() - at} ms")
    assertTrue("un fischio non è un pianto: $score", score in 0f..0.2f)
    // Dal microfono a 48 kHz: basta che risponda senza fermarsi.
    val pcm = ByteBuffer.allocate(960).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    repeat(300) { n ->
      for (i in 0 until 480) pcm.put(i, (sin(2 * PI * 440 * (n * 480 + i) / 48000) * 9000).toInt().toShort())
      Ear.audio(pcm, 48000, 1)
      Thread.sleep(5)
    }
    assertTrue("${Ear.score()}", Ear.score() in 0.0..0.2)
    Ear.close()
    assertTrue(Ear.score() < 0)
  }

  @Test
  fun movimento() {
    val still = FloatArray(960) { 80f + it % 7 }
    assertEquals(0.0, Motion.share(still, still), 0.0)
    // Il disturbo della fotocamera e una luce che si accende non sono movimenti.
    assertEquals(0.0, Motion.share(still, FloatArray(960) { still[it] + (it % 3 - 1) * 3 }), 0.0)
    assertEquals(0.0, Motion.share(still, FloatArray(960) { still[it] + 40 }), 0.0)
    val arm = FloatArray(960) { if (it in 300..340) still[it] + 50 else still[it] }
    assertTrue(Motion.share(still, arm) > 0.03)
  }

  @Test
  fun suonaSfumaEDimentica() {
    val f = File(context.cacheDir, "nota.pcm")
    val bytes = ByteBuffer.allocate(32000).order(ByteOrder.LITTLE_ENDIAN)
    repeat(16000) { bytes.putShort((sin(2 * PI * 330 * it / 16000) * 16000).toInt().toShort()) }
    f.writeBytes(bytes.array())
    assertEquals(0.0, Voice.level(), 0.0)
    Voice.play(context, f.path, 0.5f)
    Thread.sleep(6000)
    assertTrue("${Voice.level()}", Voice.level() in 0.1..0.3)
    Voice.hush()
    Thread.sleep(9000)
    assertEquals(0.0, Voice.level(), 0.0)
  }
}
