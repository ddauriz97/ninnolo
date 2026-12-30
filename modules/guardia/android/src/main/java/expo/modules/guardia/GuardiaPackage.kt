package expo.modules.guardia

import android.app.Application
import android.content.Context
import android.media.AudioAttributes
import android.media.MediaRecorder
import com.oney.WebRTCModule.WebRTCModuleOptions
import com.oney.WebRTCModule.videoEffects.ProcessorProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import org.webrtc.audio.JavaAudioDeviceModule

/** Prepara l'audio di WebRTC prima che React Native lo avvii. */
class GuardiaPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        // Di serie WebRTC è pensato per le telefonate: volume di chiamata e filtri che
        // cancellano i rumori lievi. Qui servono volume multimediale e microfono pieno.
        WebRTCModuleOptions.getInstance().audioDeviceModule =
          JavaAudioDeviceModule.builder(application)
            .setAudioSource(MediaRecorder.AudioSource.MIC)
            .setUseHardwareAcousticEchoCanceler(false)
            .setUseHardwareNoiseSuppressor(false)
            .setSamplesReadyCallback(Studio)
            .setAudioAttributes(
              AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            )
            .createAudioDeviceModule()
        ProcessorProvider.addProcessor("obiettivo") { Lens() }
      }
    })
}
