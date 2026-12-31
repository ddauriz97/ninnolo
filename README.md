<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo-light.svg" width="128" alt="Icona di Ninnolo: una n che si china su un punto">
</picture>

# Ninnolo

Baby monitor audio e video per Android e iPhone. Gratis, senza account, pubblicità o server: audio e video
passano solo sulla rete locale, cifrati, da un telefono all'altro.

**Stato: in prova.** Su Android gira anche a schermo spento. Su iPhone l'audio continua a telefono
bloccato (provato per 50 secondi); video e nottate intere non sono ancora provati. Non usarla da sola
finché non hai completato le prove in fondo a questa pagina.

## Come si usa

1. Metti i due telefoni sulla stessa Wi-Fi. Se non c'è, o se non si trovano, attiva l'hotspot su uno
   e collega l'altro.
2. Nella stanza: **Con il bimbo**, inquadra la culla e tocca **Collega l'altro telefono**. Compare un codice QR,
   con sotto un codice di 8 cifre.
3. Sull'altro telefono: **Con me**, poi inquadra il QR. Se non ha la fotocamera, **Scrivi il codice**.
4. Quando leggi **Nessun rumore** o **C'è rumore** sei in ascolto e puoi bloccare il telefono del genitore. Quello del bimbo si può bloccare
   solo con **Solo audio**; con il video va lasciato sbloccato, perché Android e iOS spengono la
   fotocamera a schermo bloccato. Dopo 30 secondi senza tocchi lo schermo diventa nero da solo.

Sotto il video ci sono tre comandi per la stanza:

- **Parla**: si tiene premuto e il bimbo ti sente.
- **Ninna nanna**: Brahms, un fruscio o la tua voce registrata, per 10, 20 o 40 minuti. Può partire da sola quando
  piange. L'avviso arriva sempre: la musica del telefono non conta come rumore, un pianto sopra la musica sì.
- **Luce**: lo schermo del telefono nella stanza fa da lucina arancione. Serve Ninnolo aperta sullo schermo.

**Togli l'audio** silenzia la stanza sul telefono del genitore: con il rumore vibra, e l'allarme suona
comunque.

Al buio completo il video non mostra nulla: i telefoni non hanno la visione notturna. Serve una lucina.

Se l'audio manca per 10 secondi (si cambia nelle Impostazioni), il telefono del genitore suona e vibra,
e intanto prova a ricollegarsi. Succede anche se si ferma il microfono, se si scarica il telefono del bimbo o se
qualcuno chiude l'app in camera. Se invece si tocca **Ferma** nella stanza, l'allarme aspetta 2 minuti (si cambia):
è il tempo di tornare all'altro telefono e smettere anche lì.

**Smetti** e **Ferma** si tengono premuti; con un tocco breve chiedono conferma. L'app segue la rotazione del telefono
e ha un aspetto chiaro e uno scuro. In fondo alla schermata iniziale c'è la versione.

## Pianto, movimento e notifiche

- Con un Android nella stanza, Ninnolo prova a distinguere il **pianto** dagli altri rumori. All'inizio avvisa comunque
  per tutti; in **Regola** si può scegliere di ignorare quelli lievi che non sembrano pianto. Un rumore forte avvisa
  sempre. Su 40 pianti registrati ne riconosce 39, e scambia per pianto 2 rumori su 200 (un gatto e una porta): bene, ma
  non è una garanzia.
- **Se si muove in silenzio** avvisa quando l'immagine cambia senza rumori. È spento all'inizio; serve un po' di luce.
- **Notifica per ogni rumore** serve per l'orologio, se mostra le notifiche del telefono. Sul telefono Android non
  suona, perché lo fa già l'ascolto. Su iPhone è spenta all'inizio.

## La notte, le registrazioni e lo zoom

- Sotto il video c'è la **notte in una striscia**: toccala per vedere l'elenco dei rumori, il tempo senza rumori e la
  pausa più lunga, e per riguardare i filmati. Sono i rumori, non il sonno: Ninnolo non sa se il bimbo dorme.
- **Registra** offre tre scelte: niente, solo i rumori (da 10 secondi prima a 15 dopo) oppure tutto.
  I filmati nascono sul telefono del bimbo; quelli dei rumori si copiano da soli su quello del
  genitore. Quando si smette, i due telefoni finiscono di copiare gli ultimi. Non vanno mai su internet, nemmeno con
  il backup del telefono.
- La registrazione completa resta sul telefono del bimbo, in file da 5 minuti. Smettendo di ascoltare la si può
  copiare. Occupa circa 500 MB l'ora; sotto i 500 MB liberi si ferma.
- Un iPhone può ascoltare e rivedere tutto, ma **per ora non registra** se è lui nella stanza.
- **Zoom**: sul video a tutto schermo tocca due volte dove vuoi ingrandire, oppure pizzica, e trascina per spostarti
  ovunque nell'immagine. Vale solo per chi guarda: la stanza trasmette e registra sempre tutta l'inquadratura.

Prima di registrare in casa d'altri, avvisa chi c'è.

Su Android l'allarme usa il volume della sveglia e suona anche con il telefono in silenzioso (si può scegliere
**Vibra soltanto**). Se quel volume è basso, l'app lo dice prima di cominciare. Su iPhone usa il volume normale: tienilo
alto.

## Creare l'APK Android

1. Carica questi file in un repository GitHub, ramo `main`.
2. Apri **Actions > APK Android**. Parte da solo a ogni modifica.
3. A fine build scarica `ninnolo-apk` da **Artifacts**.

L'APK è firmato con la chiave di prova pubblica di React Native. Va bene per i tuoi telefoni; prima
di darlo ad altri serve una chiave tua.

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
[store/app-store.md](store/app-store.md). L'informativa sulla privacy è in [PRIVACY.md](PRIVACY.md).

## Prove da fare prima di fidarsi

Per ogni coppia: Android/Android, iPhone/iPhone, iPhone in camera con Android al genitore e viceversa.

- [ ] Collegamento su Wi-Fi e su hotspot, con l'hotspot acceso prima su un telefono e poi sull'altro
- [ ] 3 ore a schermi bloccati, con audio sempre presente
- [ ] Wi-Fi spenta sul telefono del bimbo: allarme entro circa 15 secondi, poi ritorno da solo
- [ ] Modalità aereo sul telefono del genitore: allarme
- [ ] App chiusa dalle recenti, su ciascun telefono: avviso al genitore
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

## Per chi sviluppa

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
