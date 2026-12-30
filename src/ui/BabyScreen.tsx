import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Linking, View, useWindowDimensions } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { BabyView, startBaby } from '../babyMonitor';
import { Button, Notice, Screen, T, Wave } from './kit';
import { QrCode } from './QrCode';

function Awake() {
  useKeepAwake();
  return null;
}

export function BabyScreen({ onExit }: { onExit: () => void }) {
  const [view, setView] = useState<BabyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const { width } = useWindowDimensions();

  useEffect(() => {
    let gone = false;
    startBaby((v) => AppState.currentState === 'active' && !gone && setView(v))
      .then((f) => {
        if (gone) f();
        else stop.current = f;
      })
      .catch((e) => {
        if (gone) return;
        setError(
          /permission|denied|NotAllowed|Security/i.test(`${e?.name} ${e?.message ?? e}`)
            ? 'Serve il permesso per il microfono. Attivalo nelle impostazioni del telefono, poi riprova.'
            : `Non riesco ad avviare il monitor (${e?.message ?? e}). Chiudi le app che usano il microfono e riprova.`,
        );
      });
    return () => {
      gone = true;
      stop.current?.();
      stop.current = null;
    };
  }, []);

  const connected = view?.listeners.filter((l) => l.connected) ?? [];
  const confirmExit = () => {
    if (error || connected.length === 0) return onExit();
    Alert.alert('Fermare il monitor?', 'Sul telefono del genitore suonerà l’allarme.', [
      { text: 'Continua ad ascoltare', style: 'cancel' },
      { text: 'Ferma', style: 'destructive', onPress: onExit },
    ]);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmExit();
      return true;
    });
    return () => sub.remove();
  });

  if (error) {
    return (
      <Screen>
        <T v="title">Il monitor non parte</T>
        <T>{error}</T>
        <View style={{ marginTop: 'auto', gap: 12 }}>
          <Button label="Apri impostazioni" onPress={() => Linking.openSettings()} />
          <Button label="Indietro" plain onPress={onExit} />
        </View>
      </Screen>
    );
  }

  const heard = connected.length > 0;
  return (
    <Screen>
      {/* Finché nessuno ascolta lo schermo resta acceso, per mostrare il QR. */}
      {!heard && <Awake />}
      <View style={{ gap: 8 }}>
        <T v="title">
          {!heard
            ? 'Inquadra con l’altro telefono'
            : connected.length === 1
              ? 'Qualcuno ascolta'
              : `Ascoltano in ${connected.length}`}
        </T>
        {heard && <T>Ora puoi bloccare lo schermo. Lascia l’app aperta e, se puoi, il telefono in carica.</T>}
      </View>

      {heard && <Wave levels={view?.levels ?? []} />}
      {view && !view.micOk && (
        <Notice>Il microfono non risponde. Chiudi le chiamate e le altre app che lo usano.</Notice>
      )}

      {view?.code ? (
        <View style={{ alignItems: heard ? 'flex-start' : 'center', gap: 12 }}>
          {heard && <T v="heading">Aggiungi un altro telefono</T>}
          <QrCode value={view.code} size={Math.min(width - 48, heard ? 200 : 360)} />
        </View>
      ) : (
        view && (
          <Notice>
            Questo telefono non è su una Wi-Fi. Collegalo, oppure attiva l’hotspot su uno dei due telefoni e collega
            l’altro.
          </Notice>
        )
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        <T v="soft">
          Attiva Non disturbare: una telefonata ferma il microfono e fa suonare l’allarme del genitore.
        </T>
        <Button label="Ferma" plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
