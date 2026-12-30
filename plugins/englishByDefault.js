// `locales` in app.json scrive i testi di sistema in ogni lingua, ma non quelli da usare quando la lingua del
// telefono manca. Senza, Android segnala «ExtraTranslation» e ferma la build di release.
const { AndroidConfig, withStringsXml } = require('expo/config-plugins');
const { ios, ...texts } = require('../locales/system/en.json');

module.exports = (config) =>
  withStringsXml(config, (mod) => {
    const items = Object.entries(texts).map(([name, _]) => ({ $: { name }, _ }));
    mod.modResults = AndroidConfig.Strings.setStringItem(items, mod.modResults);
    return mod;
  });
