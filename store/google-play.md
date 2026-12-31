# Pubblicare Ninnolo su Google Play

Passi nell'ordine giusto, con i testi pronti da incollare. Si fa tutto dal browser. Le regole di Google cambiano:
se Play Console chiede qualcosa di diverso, vale quello che dice lei.

## 1. Account sviluppatore

1. [play.google.com/console](https://play.google.com/console): account **personale**, 25 $ una volta sola.
2. Servono un documento d'identità e una carta (non prepagata), intestati alla stessa persona. Se i dati non risultano validi, la quota non torna.
3. Con l'app **Play Console** su un telefono Android si conferma di avere un dispositivo.

Sul Play Store tutti vedono **nome legale, Paese ed email** da sviluppatore: conviene un indirizzo email apposta.

## 2. Chiave di firma

Serve a dimostrare che gli aggiornamenti arrivano da te. Si crea una volta sola, in [Cloud Shell](https://shell.cloud.google.com)
(un terminale gratuito di Google nel browser):

```
keytool -genkeypair -keystore ninnolo.jks -alias ninnolo -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Ninnolo"
```

Chiede una password due volte: sceglila lunga e salvala in un gestore di password. Poi:

```
cloudshell download ninnolo.jks
base64 -w0 ninnolo.jks; echo
```

Il primo comando scarica il file: conservane una copia. Il secondo mostra una riga molto lunga: va copiata tutta.
Su GitHub, **Settings > Secrets and variables > Actions > New repository secret**, aggiungi:

- `ANDROID_KEYSTORE`: la riga lunga
- `ANDROID_KEYSTORE_PASSWORD`: la password

Il file, la riga e la password non vanno mai in chat, in una email o tra i file del repository, che è pubblico.

## 3. Il file da caricare

**Actions > Google Play > Run workflow**. Alla fine, in **Artifacts**, c'è `ninnolo-google-play`: uno zip con dentro
`ninnolo.aab`. Se si chiama `solo-prova-non-per-google-play` mancano i segreti del passo 2.

## 4. Creare l'app

**Crea app**: nome `Ninnolo: baby monitor`, lingua predefinita **inglese (Stati Uniti)**, tipo **App**, **Gratuita**.
Accetta la firma dell'app di Google Play: la chiave definitiva la custodisce Google, la tua serve solo per caricare.

### Contenuti dell'app

| Domanda | Risposta |
| --- | --- |
| Norme sulla privacy | `https://github.com/ddauriz97/ninnolo/blob/main/PRIVACY.md` |
| Accesso all'app | Tutto è disponibile senza accesso speciale. Se c'è spazio per le istruzioni, incolla quelle sotto |
| Annunci | No |
| Classificazione dei contenuti | Categoria «Tutte le altre app»; No a tutte le domande su violenza, sesso, droghe, gioco d'azzardo, contenuti degli utenti |
| Pubblico di destinazione | Solo 18 anni e più. È per i genitori, non per i bambini |
| Sicurezza dei dati | Vedi sotto |
| App governativa, finanziaria | No |
| App per la salute | Nessuna funzione per la salute. Il modulo va compilato lo stesso |
| ID pubblicità | No |

**Istruzioni per chi controlla** (in inglese)
```
Ninnolo is a baby monitor that connects two phones on the same Wi-Fi. There is no account.
Phone A: tap "With the baby", allow microphone and camera, tap "Connect the other phone". A QR code and 8 digits appear.
Phone B: tap "With me" and scan the code, or tap "Type the code" and enter the 8 digits.
Phone B now shows and plays the room. If the Wi-Fi blocks connections between devices, use the hotspot of one phone.
```

### Sicurezza dei dati

Audio, video e registrazioni vanno da un telefono all'altro, cifrati, e nessun altro può leggerli: non contano come dati
raccolti. L'unica eccezione è ML Kit di Google, che legge il codice QR e può mandare a Google dati tecnici. Prima di
inviare, confronta le risposte con [la pagina di Google su ML Kit](https://developers.google.com/ml-kit/android-data-disclosure).

- L'app raccoglie dati? **Sì**. Sono cifrati durante il trasferimento? **Sì**.
- Tipi: **Informazioni sull'app e prestazioni > Diagnostica** e **ID dispositivo o altri ID**.
- Per tutti e due: raccolti sì, condivisi no, obbligatori, scopo **Analisi**.
- L'app non ha account, quindi non c'è un account da eliminare.

### Servizi in primo piano

Play Console chiede perché l'app lavora a schermo spento, e un **video** per ogni tipo (va bene YouTube, «non in elenco»).

**Microfono** (in inglese)
```
The phone in the baby's room keeps transmitting the sound of the room to the parent's phone while its screen is off. The user starts it by tapping "With the baby" and "Connect the other phone". A notification stays visible the whole time, and it stops when the user holds "Stop". If it were interrupted, the parent would stop hearing the baby.
```
Nel video: apri Ninnolo, **Con il bimbo**, **Solo audio**, collega l'altro telefono, blocca lo schermo, fai vedere che l'altro si sente ancora.

**Riproduzione di contenuti multimediali** (in inglese)
```
The parent's phone keeps playing the live sound of the baby's room while its screen is off, and sounds an alarm if the connection drops. The user starts it by tapping "With me" and scanning the code. A notification stays visible the whole time, and it stops when the user holds "Stop".
```
Nel video: **Con me**, inquadra il codice, blocca lo schermo, fai sentire che l'audio continua.

Attenzione: nel video non far vedere persone, bambini o codici QR ancora in uso.

## 5. Scheda dello Store

Categoria **Genitorialità**. Immagini in `store/google-play`: `icon-512.png`, `en/feature.png` e `en/1…6` per l'inglese,
`it/feature.png` e `it/1…6` per l'italiano. Le schermate sono quelle dell'app, con un'immagine d'esempio al posto del video.

### Inglese (Stati Uniti)

**Nome** (30)
```
Ninnolo: baby monitor
```
**Descrizione breve** (80)
```
Two phones, one baby monitor. Video, sound and alarm. No account, no ads.
```
**Descrizione completa** (4000)
```
How many times have you been away from home, your little one asleep in the next room, wishing you had a baby monitor you could rely on, ready in seconds?

You already have one: two phones are enough. One stays by the cot, the other stays with you. Scan a code and you can see and hear the room. No account, no ads, nothing to buy.

READY IN SECONDS
• Put both phones on the same Wi-Fi, or use the hotspot of one of them.
• By the cot, tap "With the baby", frame the cot, then "Connect the other phone".
• On your phone, tap "With me" and scan the code. Without a camera, type 8 digits.
• When you read "No noise" you are listening, and you can lock your phone.

IT SPEAKS UP WHEN SOMETHING GOES WRONG
• If the sound stops for 10 seconds, your phone sounds an alarm, even in silent mode, and tries to reconnect.
• It tells you if the microphone stops or the battery in the room is running low.
• If the video freezes it says so, instead of showing an old picture.

IT TELLS CRYING FROM OTHER NOISES
• The phone in the room recognises crying by itself, without the internet.
• It can be wrong, so a loud noise always alerts you.
• You choose: sound, vibration or both, and for soft, medium or loud noises.
• If you like, it also tells you when your baby moves without making a sound.

SOOTHE WITHOUT GETTING UP
• Hold "Talk" and your baby hears you.
• Start a lullaby, white noise or your own recorded voice, even by itself when your baby cries.
• Turn on a warm night light on the screen of the phone in the room.

LOOK BACK AT THE NIGHT
• See when there was noise and the longest pause, and watch the recording of each noise.
• Double-tap the video to zoom, then drag to move around.

IT STAYS BETWEEN YOUR PHONES
• Audio and video are encrypted and travel only over your local network. There is no server.
• Only someone who scans your code, or knows its 8 digits, can connect.
• Recordings are deleted by themselves after 7 days. You can change this.

GOOD TO KNOW
• You need two phones. It works with iPhone too.
• Phones cannot see in total darkness: a small light is enough.
• Keep the phone in the room plugged in. With video on, leave it unlocked: the screen goes dark by itself.
• An iPhone in the baby's room cannot record or recognise crying yet.
• Ninnolo is not a medical device, does not monitor breathing and does not replace an adult.
```

### Italiano

**Nome** (30)
```
Ninnolo: baby monitor
```
**Descrizione breve** (80)
```
Due telefoni, un baby monitor. Video, audio e allarme. Senza account né annunci.
```
**Descrizione completa** (4000)
```
Quante volte, fuori casa, avresti voluto un baby monitor affidabile e pronto in pochi secondi, per controllare il tuo bimbo nella stanza accanto?

Ce l'hai già: bastano due telefoni. Uno resta vicino alla culla, l'altro resta con te. Inquadri un codice, e vedi e senti la stanza. Senza account, senza pubblicità, senza niente da comprare.

PRONTO IN POCHI SECONDI
• Metti i due telefoni sulla stessa Wi-Fi, oppure usa l'hotspot di uno dei due.
• Vicino alla culla tocca «Con il bimbo», inquadra la culla e poi «Collega l'altro telefono».
• Sul tuo telefono tocca «Con me» e inquadra il codice. Senza fotocamera, scrivi 8 cifre.
• Quando leggi «Nessun rumore» sei in ascolto, e puoi bloccare il telefono.

SI FA SENTIRE SE QUALCOSA NON VA
• Se l'audio manca per 10 secondi il tuo telefono suona, anche in silenzioso, e prova a ricollegarsi.
• Ti dice se il microfono si è fermato o se il telefono nella stanza si sta scaricando.
• Se il video si blocca te lo dice, invece di mostrarti un'immagine vecchia.

DISTINGUE IL PIANTO DAGLI ALTRI RUMORI
• Il telefono nella stanza riconosce il pianto da solo, senza internet.
• Può sbagliare, per questo un rumore forte ti avvisa sempre.
• Scegli tu: audio, vibrazione o entrambi, e per rumori lievi, medi o forti.
• Se vuoi, ti avvisa anche quando il bimbo si muove in silenzio.

LO CALMI SENZA ALZARTI
• Tieni premuto «Parla» e ti sente.
• Fai partire una ninna nanna, un fruscio o la tua voce registrata, anche da sola quando piange.
• Accendi una luce calda sullo schermo del telefono nella stanza.

RIVEDI COM'È ANDATA LA NOTTE
• Vedi quando c'è stato rumore e la pausa più lunga, e riguardi il filmato di ogni rumore.
• Tocca due volte il video per ingrandire, poi trascina per spostarti.

RESTA TUTTO TRA I TUOI TELEFONI
• Audio e video sono cifrati e passano solo sulla rete locale. Non c'è un server.
• Si collega solo chi inquadra il tuo codice o conosce le sue 8 cifre.
• Le registrazioni si cancellano da sole dopo 7 giorni. Puoi cambiarlo.

DA SAPERE
• Servono due telefoni. Funziona anche con iPhone.
• I telefoni non vedono al buio completo: basta una lucina.
• Tieni in carica il telefono nella stanza. Con il video lascialo sbloccato: lo schermo si oscura da solo.
• Un iPhone nella stanza del bimbo per ora non registra e non riconosce il pianto.
• Ninnolo non è un dispositivo medico, non controlla il respiro e non sostituisce un adulto.
```

## 6. Test, nell'ordine

1. **Test interno**: carica `ninnolo.aab`, aggiungi le email Google di chi prova e manda il link. Serve a controllare che si installi.
   Prima va disinstallato l'APK di GitHub: ha una firma diversa. Le registrazioni si perdono: salva quelle che vuoi tenere.
2. **Test chiuso**: obbligatorio per gli account personali nuovi. Servono almeno **12 persone** iscritte per **14 giorni di fila**.
   Chi esce e rientra ricomincia da capo, quindi meglio invitarne 15 o più. Devono avere un telefono Android e usare davvero l'app.
3. **Richiedi l'accesso alla produzione**: Google chiede come hai trovato le persone, cosa hanno detto e cosa hai migliorato.
   Conviene segnarsi i commenti durante il test. La risposta arriva di solito entro 7 giorni.
4. **Produzione**: scegli i Paesi e invia.

Prima della produzione, completa le prove di [docs/sviluppo.md](../docs/sviluppo.md) su telefoni veri.

## Aggiornamenti

Alza `version` in `app.json`, avvia **Actions > Google Play** e carica il nuovo file nella stessa traccia. Il numero di build aumenta da solo.
