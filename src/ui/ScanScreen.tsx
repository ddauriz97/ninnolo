import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { decodePairing } from '../core/protocol';
import { Button, Notice, Screen, T } from './kit';

export function ScanScreen({ onCode, onExit }: { onCode: (c: string) => void; onExit: () => void }) {
  const [permission, request] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) request();
  }, [permission?.granted]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onExit();
      return true;
    });
    return () => sub.remove();
  }, [onExit]);

  if (permission && !permission.granted) {
    return (
      <Screen>
        <T v="title">Serve la fotocamera</T>
        <T>Solo per leggere il codice sul telefono del bimbo.</T>
        <View style={{ marginTop: 'auto', gap: 12 }}>
          <Button
            label={permission.canAskAgain ? 'Consenti la fotocamera' : 'Apri impostazioni'}
            onPress={() => (permission.canAskAgain ? request() : Linking.openSettings())}
          />
          <Button label="Indietro" plain onPress={onExit} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen fixed>
      <View style={{ flex: 1, padding: 24, gap: 24 }}>
        <T v="title">Inquadra il codice sul telefono del bimbo</T>
        <View style={{ flex: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
          {permission?.granted && (
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (done.current) return;
                if (!decodePairing(data)) return setWrong(true);
                done.current = true;
                onCode(data);
              }}
            />
          )}
        </View>
        {wrong && <Notice>Questo codice non è di Ninnolo.</Notice>}
        <Button label="Indietro" plain onPress={onExit} />
      </View>
    </Screen>
  );
}
