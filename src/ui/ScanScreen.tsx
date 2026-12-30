import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { decodePairing } from '../core/protocol';
import { t } from '../i18n';
import { TypeCode } from './TypeCode';
import { Button, Notice, Screen, T } from './kit';

export function ScanScreen({ onCode, onExit }: { onCode: (c: string) => void; onExit: () => void }) {
  const [permission, request] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const [typing, setTyping] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) request();
  }, [permission?.granted]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (typing) setTyping(false);
      else onExit();
      return true;
    });
    return () => sub.remove();
  }, [onExit, typing]);

  if (typing) return <TypeCode onCode={onCode} onExit={() => setTyping(false)} />;

  if (permission && !permission.granted) {
    return (
      <Screen>
        <T v="title">{t('needCamera')}</T>
        <T>{t('needCameraHint')}</T>
        <View style={{ marginTop: 'auto', gap: 12 }}>
          <Button
            label={permission.canAskAgain ? t('allowCamera') : t('openSettings')}
            onPress={() => (permission.canAskAgain ? request() : Linking.openSettings())}
          />
          <Button label={t('typeCode')} plain onPress={() => setTyping(true)} />
          <Button label={t('back')} plain onPress={onExit} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen fixed>
      <View style={{ flex: 1, padding: 24, gap: 24 }}>
        <T v="title">{t('scanTitle')}</T>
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
        {wrong && <Notice>{t('notNinnolo')}</Notice>}
        <View style={{ gap: 12 }}>
          <Button label={t('typeCode')} plain onPress={() => setTyping(true)} />
          <Button label={t('back')} plain onPress={onExit} />
        </View>
      </View>
    </Screen>
  );
}
