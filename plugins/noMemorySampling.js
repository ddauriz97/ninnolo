const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Da Android 14 il sistema accende a caso, su pochi avvii, un controllo della memoria (GWP-ASan).
 * Risalendo le chiamate esce dalla pila separata che usa Hermes e chiude l'app: visto sull'emulatore.
 */
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    c.modResults.manifest.application[0].$['android:gwpAsanMode'] = 'never';
    return c;
  });
