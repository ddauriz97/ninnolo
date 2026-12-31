# Scheda App Store di Ninnolo

Testi pronti da incollare in App Store Connect. Tra parentesi il limite di Apple. Apple rifiuta le schede che
nominano altre piattaforme (regola 2.3.10): qui Android non compare, e non va aggiunto. La regola vale anche per i
testi dentro l'app.

## Testi (italiano)

**Nome** (30)
```
Ninnolo: baby monitor
```

**Sottotitolo** (30)
```
Audio e video senza account
```

**Testo promozionale** (170)
```
Due telefoni, un codice QR e senti la stanza del bimbo. Gratis, senza account e senza pubblicità: audio e video restano sulla tua rete.
```

**Descrizione** (4000)
```
Ninnolo trasforma due telefoni in un baby monitor. Uno resta nella stanza del bimbo, l'altro resta con te.

COME FUNZIONA
• Metti i due telefoni sulla stessa Wi-Fi, oppure usa l'hotspot di uno dei due.
• Nella stanza tocca «Con il bimbo», inquadra la culla e tocca «Collega l'altro telefono»: compare un codice QR.
• Sull'altro telefono tocca «Con me» e inquadra il codice. Senza fotocamera puoi scrivere 8 cifre.
• Quando leggi «Nessun rumore» sei in ascolto e puoi bloccare il tuo telefono: l'audio continua.

TI AVVISA SE QUALCOSA NON VA
• Se l'audio manca per 10 secondi il tuo telefono suona e vibra, e intanto prova a ricollegarsi. Puoi scegliere anche 20 o 30 secondi.
• Se fermi tu il monitor nella stanza, hai 2 minuti per smettere anche sull'altro telefono prima che suoni.
• L'allarme comincia piano e cresce: scegli tra tre suoni.
• Ti dice se il microfono del bimbo si è fermato o se il suo telefono si sta scaricando.
• Se il video si blocca te lo dice, invece di mostrarti un'immagine vecchia.

DECIDI TU COSA SENTIRE
• Audio, vibrazione o entrambi. Puoi togliere l'audio con un tocco: l'allarme suona comunque.
• La vibrazione parte con rumori lievi, medi o forti: scegli tu.
• L'elenco della notte mostra quando ci sono stati rumori e la pausa più lunga.
• Tocca due volte il video per ingrandire, poi trascina per spostarti.
• Video e audio, oppure solo audio.
• Fino a 4 telefoni in ascolto insieme.
• Se vuoi, ti avvisa anche quando il bimbo si muove in silenzio, e manda una notifica per ogni rumore.
• Lo schermo nella stanza diventa nero da solo, così il video continua senza fare luce.

CALMALO DA LONTANO
• Tieni premuto «Parla» e ti sente.
• Fai partire una ninna nanna, un fruscio o la tua voce registrata. Può partire anche da sola quando c'è rumore.
• Accendi una luce calda sullo schermo del telefono nella stanza.

RESTA TUTTO TRA I TUOI TELEFONI
• Nessun account, nessuna pubblicità, nessun acquisto.
• Audio e video sono cifrati e passano solo sulla rete locale. Non c'è un server.
• Si collega solo chi inquadra il tuo codice QR o conosce le sue 8 cifre.

DA SAPERE
• Servono due dispositivi.
• Al buio completo il video non mostra nulla: serve una lucina.
• Il video si ferma se blocchi il telefono nella stanza. L'audio no.
• Un iPhone o iPad nella stanza per ora non registra: senti e vedi solo in diretta.
• Tieni in carica il telefono del bimbo e alto il volume del tuo.
• Ninnolo non è un dispositivo medico, non controlla il respiro e non sostituisce la presenza di un adulto.
```

**Parole chiave** (100)
```
neonato,bimbo,bebè,telecamera,pianto,nanna,culla,cameretta,genitori,wifi,ascolto,sonno,bambino
```

**Novità** (solo dagli aggiornamenti in poi)

## Dati della scheda

| Campo | Valore |
| --- | --- |
| Lingua principale | Italiano |
| Lingue dell'app | 37, scelte da sole in base al telefono; inglese se la lingua manca. Questa scheda è solo in italiano: App Store Connect permette di aggiungerne altre |
| Categoria | Stile di vita; secondaria Utility. Non Medicina: porta controlli più severi (regola 1.4.1) |
| Prezzo | Gratis |
| URL privacy | https://github.com/ddauriz97/ninnolo/blob/main/PRIVACY.md |
| URL assistenza | https://github.com/ddauriz97/ninnolo/issues |
| Privacy dell'app | Dati non raccolti |
| Tracciamento | No |
| Età | Nessun contenuto sensibile. Non inserirla nella categoria Bambini: è per i genitori |
| Copyright | Anno e nome del titolare dell'account |

## Note per la revisione (in inglese, da incollare)

```
Ninnolo is a baby monitor that connects two devices on the same local network. There is no account and no server.

HOW TO TEST (two devices on the same Wi-Fi, or one connected to the other's hotspot)
1. Device A: open the app, tap "With the baby", allow microphone and camera, then tap "Connect the other phone". A QR code appears.
2. Device B: open the app, tap "With me", allow camera, scan the code on device A, allow Local Network.
   Without a camera: tap "Type the code" and enter the 8 digits shown under the QR code.
3. Device B shows "No noise" or "There is noise": you hear and see the room.
4. Lock device B: audio continues.
5. Turn off Wi-Fi on device A: after about 10 seconds device B sounds an alarm.

If the Wi-Fi blocks connections between devices (guest or corporate networks), use a Personal Hotspot.

BACKGROUND AUDIO
Device A records the room and device B plays it for hours with the screen locked. Audio is the purpose of the app and runs for the whole session. It stops when the user holds "Stop" on either device.

TIME SENSITIVE NOTIFICATION
Device B schedules one local notification that is only delivered if the app is closed while listening, so a sleeping parent knows the monitor has stopped. If the parent turns on "Notification for each noise" (off by default), a noise in the room also sends one, so it can reach a watch.

MICROPHONE ON DEVICE B
It is on only while the parent holds "Talk" or records a lullaby message. The voice goes to device A over the same encrypted connection.

PRIVACY
Audio and video go directly between the two devices, encrypted (DTLS-SRTP). Nothing is sent to us. An iPhone or iPad in the baby's room does not record. If another device in the room records noises, the clips are copied to device B over the same encrypted connection, stay in the app's private folder (excluded from iCloud backup) and are deleted after 7 days by default.
```

Allega anche un breve video dei due telefoni che si collegano: chi controlla l'app spesso ha un solo dispositivo.

## Screenshot

PNG o JPEG, senza trasparenza, da 1 a 10 per formato.

| Formato | Pixel in verticale | Serve |
| --- | --- | --- |
| iPhone 6,3" | 1206 × 2622 | Sì |
| iPhone 6,9" | 1320 × 2868 | Consigliato |
| iPad 13" | 2064 × 2752 oppure 2048 × 2732 | Sì, perché l'app funziona su iPad |

**Da rifare**: quelli pronti mostrano la grafica della versione 1.0.

- `store/screenshots/iphone-6.3/`: 1206 × 2622
- `store/screenshots/ipad-13/`: 2048 × 2732

Sono schermate vere dell'app nel simulatore, con un telefono del bimbo simulato (solo audio) e un indirizzo di
esempio nel QR. Una schermata con il video va fatta con due telefoni veri.

Da aprile 2027 Apple chiede anche gli screenshot per iPhone Duo.

## Cosa deve fare il titolare dell'account

- [ ] Registrare `it.ninnolo.app` su developer.apple.com e attivare **Time Sensitive Notifications**. Senza,
      la firma fallisce.
- [ ] Creare l'app in App Store Connect e i segreti GitHub (vedi [docs/sviluppo.md](../docs/sviluppo.md)).
- [ ] Unire queste modifiche in `main`: l'URL della privacy funziona solo da quel momento.
- [ ] Rispondere sulla crittografia. L'app usa algoritmi standard (DTLS-SRTP e NaCl) oltre a quelli di iOS. Se
      distribuisci in Francia possono servire documenti in più: escluderla evita il problema.
- [ ] Dichiarare se sei un operatore commerciale (DSA): è obbligatorio per distribuire nell'Unione europea.
- [ ] Completare le prove di [docs/sviluppo.md](../docs/sviluppo.md) su telefoni veri, prima di inviare: Apple non accetta versioni di prova
      (regola 2.2) e qui un guasto non segnalato è un rischio reale.
