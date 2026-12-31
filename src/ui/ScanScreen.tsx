import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { decodePairing } from '../core/protocol';
import { t } from '../i18n';
import { TypeCode } from './TypeCode';
import { Art } from './art';
import { Back, Bar, Button, Head, Notice, Page } from './kit';
import { useBack } from './useBack';

export function ScanScreen({ onCode, onExit }: { onCode: (c: string) => void; onExit: () => void }) {
  const [permission, request] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const [typing, setTyping] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) request();
  }, [permission?.granted]);
  useBack(() => (typing ? setTyping(false) : onExit()));

  if (typing) return <TypeCode onCode={onCode} onExit={() => setTyping(false)} />;

  const refused = permission && !permission.granted;
  const type = <Button label={t('typeCode')} plain onPress={() => setTyping(true)} />;
  return (
    <Page
      top={
        <Bar>
          <Back onPress={onExit} />
        </Bar>
      }
      left={
        <>
          <Head title={t(refused ? 'needCamera' : 'scanTitle')}>{t(refused ? 'needCameraHint' : 'scanHint')}</Head>
          {wrong && <Notice>{t('notNinnolo')}</Notice>}
        </>
      }
      right={
        <View style={{ flexGrow: refused ? 0 : 1, minHeight: 220, borderRadius: 22, overflow: 'hidden', backgroundColor: '#10121C' }}>
          {refused && (
            <View style={{ height: 220 }}>
              <Art name="link" />
            </View>
          )}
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
      }
      footer={
        <>
          {refused && (
            <Button
              label={permission.canAskAgain ? t('allowCamera') : t('openSettings')}
              onPress={() => (permission.canAskAgain ? request() : Linking.openSettings())}
            />
          )}
          {type}
        </>
      }
    />
  );
}
