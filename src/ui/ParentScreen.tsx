import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { ParentControls, ParentView, startParent } from '../parentMonitor';
import { Sensitivity, THRESHOLD_DB } from '../core/noise';
import { Button, Choice, Notice, Screen, T, Wave } from './kit';

function Awake() {
  useKeepAwake();
  return null;
}

const clock = (t: number) =>
  new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

function headline(v: ParentView | null): { text: string; detail: string; bad?: boolean } {
  switch (v?.state) {
    case 'live':
      return { text: 'In ascolto', detail: 'Puoi bloccare lo schermo.' };
    case 'lost':
      return {
        text: 'Collegamento perso',
        detail: 'Mi sto ricollegando. Intanto vai a controllare il bimbo.',
        bad: true,
      };
    case 'micDead':
      return {
        text: 'Microfono fermo',
        detail: 'Il telefono del bimbo risponde, ma il suo microfono no. Controlla se c’è una chiamata in corso.',
        bad: true,
      };
    case 'stopped':
      return {
        text: 'Monitor fermato',
        detail: 'Qualcuno ha fermato l’app sul telefono del bimbo.',
        bad: true,
      };
    case 'full':
      return {
        text: 'Posti esauriti',
        detail: 'Ci sono già 4 telefoni in ascolto. Fermane uno.'
      };
    default:
      return { text: 'Mi collego…', detail: 'Non sei ancora in ascolto.' };
  }
}

export function ParentScreen({ code, onExit }: { code: string; onExit: () => void }) {
  const [view, setView] = useState<ParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'audio' | 'both' | 'buzz'>('both');
  const [sensitivity, setSensitivity] = useState<Sensitivity>('media');
  const controls = useRef<ParentControls | null>(null);

  useEffect(() => {
    let gone = false;
    startParent(code, (v) => AppState.currentState === 'active' && !gone && setView(v))
      .then((c) => {
        if (gone) c.stop();
        else controls.current = c;
      })
      .catch((e) => !gone && setError(String(e?.message ?? e)));
    return () => {
      gone = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, [code]);

  const confirmExit = () => {
    if (!view?.everLive) return onExit();
    Alert.alert('Smettere di ascoltare?', undefined, [
      { text: 'Continua', style: 'cancel' },
      { text: 'Smetti', style: 'destructive', onPress: onExit },
    ]);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmExit();
      return true;
    });
    return () => sub.remove();
  });

  const h = headline(view);
  const live = view?.state === 'live';
  // Il rosso solo se prima si sentiva: durante il primo collegamento non c'è allarme.
  const bad = !!h.bad && !!view?.everLive;
  const battery = view && view.battery >= 0 ? Math.round(view.battery * 100) : null;

  return (
    <Screen alarm={bad}>
      {!view?.everLive && <Awake />}
      <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
        <T v="title">{h.text}</T>
        <T>{h.detail}</T>
      </View>
      {error && <Notice>{error}</Notice>}

      {view?.alarm && (
        <Button label="Zittisci per 1 minuto" onPress={() => controls.current?.snooze()} />
      )}

      {view && !view.everLive && view.waitingMs > 12000 && (
        <Notice>
          I telefoni non si trovano. Controlla che siano sulla stessa Wi-Fi. Se è una rete per ospiti può bloccarli:
          attiva l’hotspot su uno, collega l’altro e inquadra di nuovo il codice. Su iPhone, Ninnolo deve avere il
          permesso Rete locale.
        </Notice>
      )}

      {view?.everLive && (
        <View style={{ gap: 12 }}>
          <Wave levels={view.levels} threshold={mode === 'audio' ? undefined : THRESHOLD_DB[sensitivity]} />
          <T v="soft">{view.noiseAt ? `Ultimo rumore alle ${clock(view.noiseAt)}` : 'Nessun rumore finora'}</T>
        </View>
      )}
      {live && view.micSilent && (
        <Notice>Il microfono del bimbo non capta nulla da un po’. Controlla che non sia coperto.</Notice>
      )}
      {live && view.lowVolume && mode !== 'buzz' && (
        <Notice>Il volume di questo telefono è basso. Alzalo per sentire.</Notice>
      )}
      {live && battery !== null && battery <= 15 && !view.charging && (
        <Notice>{`Il telefono del bimbo è al ${battery}%. Mettilo in carica.`}</Notice>
      )}

      {!bad && (
        <>
          <Choice
            label="Avvisami con"
            value={mode}
            onChange={(m) => {
              setMode(m);
              controls.current?.setMuted(m === 'buzz');
              controls.current?.setVibrate(m !== 'audio');
            }}
            options={[
              { value: 'both', label: 'Entrambi' },
              { value: 'audio', label: 'Audio' },
              { value: 'buzz', label: 'Vibrazione' },
            ]}
          />
          {mode !== 'audio' && (
            <Choice
              label="Vibra se il rumore è"
              value={sensitivity}
              onChange={(v) => {
                setSensitivity(v);
                controls.current?.setSensitivity(v);
              }}
              options={[
                { value: 'alta', label: 'Lieve' },
                { value: 'media', label: 'Medio' },
                { value: 'bassa', label: 'Forte' },
              ]}
            />
          )}
        </>
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        {(battery !== null || view?.lastLoss) && (
          <View>
            {battery !== null && (
              <T v="soft">
                {`Telefono del bimbo: batteria ${battery}%${view?.charging ? ', in carica' : ''}`}
              </T>
            )}
            {view?.lastLoss && (
              <T v="soft">
                {`Ultima interruzione alle ${clock(view.lastLoss.at)}, per ${view.lastLoss.seconds} secondi`}
              </T>
            )}
          </View>
        )}
        <Button label="Smetti di ascoltare" plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
