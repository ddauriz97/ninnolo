# Ninnolo per chi sviluppa

## Prove da fare prima di fidarsi

Per ogni coppia di telefoni: Android/Android, iPhone/iPhone, iPhone in camera con Android al genitore e viceversa.

- [ ] Collegamento su Wi-Fi e su hotspot, con l'hotspot acceso prima su un telefono e poi sull'altro
- [ ] 3 ore a schermi bloccati, con audio sempre presente
- [ ] Wi-Fi spenta sul telefono del bimbo: allarme entro circa 15 secondi, poi ritorno da solo
- [ ] Modalità aereo sul telefono del genitore: allarme
- [ ] App chiusa dalle recenti: dal telefono del genitore suona l'allarme scelto in Ninnolo; da quello del bimbo resta in silenzio e suona quello del genitore
- [ ] Telefonata in arrivo sul telefono del bimbo: allarme, poi ripresa
- [ ] Video: diretta, cambio fotocamera, schermo oscurato per 2 ore, temperatura del telefono in carica
- [ ] Blocco e sblocco del telefono del bimbo: il video va in pausa e poi riparte, l'audio non si ferma
- [ ] Codice di 8 cifre al posto del QR, su Wi-Fi e su hotspot
- [ ] Registrazione di un pianto vero: ci sono i 10 secondi prima, audio e video vanno insieme
- [ ] Registrazione completa per 2 ore con il telefono in carica: temperatura e spazio occupato
- [ ] **Ferma** nella stanza con il genitore in ascolto: conto alla rovescia di 2 minuti, poi l'allarme
- [ ] Smettere dal telefono del genitore subito dopo un rumore: l'ultimo filmato c'è su tutti e due i telefoni
- [ ] **Parla**: la voce si sente nella stanza, senza fischi, e l'ascolto riprende appena si lascia
- [ ] Ninna nanna per 20 minuti: volume giusto, nessun avviso per la musica, avviso se il bimbo piange
- [ ] Voce registrata su ciascun tipo di telefono e suonata nella stanza
- [ ] Luce accesa e spenta da lontano, con il telefono nella stanza oscurato
- [ ] Notifica sull'orologio a telefono bloccato
- [ ] **Se si muove in silenzio** al buio con la lucina: niente avvisi a vuoto
- [ ] Un respiro o un lamento leggero si sente dall'altra stanza
- [ ] Allarme udibile con suoneria silenziosa e Non disturbare

Su Xiaomi, Huawei, Oppo e Samsung imposta la batteria di Ninnolo su **Nessuna restrizione**: alcuni
modelli chiudono le app in background.

## Creare l'APK Android

1. Carica questi file in un repository GitHub, ramo `main`.
2. Apri **Actions > APK Android**. Parte da solo a ogni modifica dell'app; testi e immagini del negozio non lo fanno partire.
3. A fine build scarica `ninnolo-apk` da **Artifacts**.

Le compilazioni riusano il lavoro delle precedenti (Gradle e ccache, in `.github/actions/android`). La versione per
Google Play riparte invece da capo, con tutti i controlli.

L'APK è firmato con la chiave di prova pubblica di React Native. Va bene per i tuoi telefoni, non per darlo ad altri.
La versione per il Play Store si crea con **Actions > Google Play**, firmata con una chiave tua: i passi sono in
[store/google-play.md](../store/google-play.md).

## Creare la versione iPhone

Il titolare dell'account Apple Developer deve, una volta sola:

1. Registrare un Bundle ID su developer.apple.com (Certificates, Identifiers & Profiles) e attivare
   **Time Sensitive Notifications**. Se non è `it.ninnolo.app`, cambia `bundleIdentifier` in `app.json`.
2. Creare l'app in App Store Connect con quel Bundle ID.
3. In App Store Connect, **Utenti e accessi > Integrazioni**, creare una chiave API con ruolo Admin.
   La chiave dà pieno accesso all'account: va inserita da lui su GitHub, mai mandata in chat.
4. Su GitHub, **Settings > Secrets and variables > Actions**, aggiungere:
   - `APPLE_TEAM_ID`: codice del team
   - `ASC_KEY_ID`: ID della chiave
   - `ASC_ISSUER_ID`: ID emittente
   - `ASC_KEY_P8`: contenuto completo del file `.p8`

Poi avvia **Actions > iPhone (TestFlight)**. Senza i segreti, o togliendo la spunta da **Invia a TestFlight**, il flusso
compila soltanto, senza inviare: è utile per trovare errori. App Store Connect chiederà informazioni sulla crittografia:
l'app usa algoritmi standard (DTLS-SRTP e NaCl) in aggiunta a quelli di iOS. Risponde il titolare.

I testi per l'App Store, le note per la revisione e l'elenco di cosa resta da fare sono in
[store/app-store.md](../store/app-store.md). L'informativa sulla privacy è in [PRIVACY.md](../PRIVACY.md).

## Il codice

    npm ci
    npm test            # vero TCP e vero WebRTC, microfono finto
    npm run typecheck

- `src/core`: protocollo, collegamento e controlli. Non dipende da React Native.
- `src/core/code.ts`: abbinamento con 8 cifre. Usa CPace, così chi ascolta la Wi-Fi non può provare tutti i
  codici; dopo 5 errori il codice cambia. La ricerca copre la rete /24 del telefono.
- `src/core/room.ts`: suoni nella stanza. `EchoGuard` toglie dal microfono la musica che il telefono sta suonando.
- `modules/guardia/android/src/main/assets/yamnet.tflite`: il modello che riconosce il pianto,
  [YAMNet](https://ai.google.dev/edge/mediapipe/solutions/audio/audio_classifier) di Google, licenza Apache 2.0.
- `tools/suoni.py`: genera la ninna nanna e il fruscio in `assets/sounds`.
- `modules/guardia`: servizio in background, allarme e ricerca sulla rete, in Kotlin e Swift. L'allarme è nativo e suona
  se JavaScript smette di dare il battito: su Android i timer JS si fermano a schermo spento.
- `locales`: le traduzioni. L'app usa la prima lingua del telefono che conosce, altrimenti l'inglese. I testi delle
  schermate sono in `locales/app`, i permessi e le notifiche in `locales/system`. Per aggiungere una lingua servono i
  due file, `src/core/language.ts`, `src/i18n.ts` e `app.json`: `npm test` controlla che combacino.
- `test/e2e`: l'app vera su un emulatore Android, con il secondo telefono simulato
  (**Actions > Prova Android**).
- `patches`: disattiva il monitor di rete di WebRTC, che su Android scarta l'interfaccia hotspot.
- `android` e `ios` si generano con `npx expo prebuild`: non vanno modificate a mano.
