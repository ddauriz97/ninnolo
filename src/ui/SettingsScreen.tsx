import { View } from 'react-native';
import guardia from '../../modules/guardia';
import { Settings, setSetting, useSettings } from '../settings';
import { Button, Choice, Screen, T } from './kit';
import { useBack } from './useBack';

export function SettingsScreen({ onExit }: { onExit: () => void }) {
  const v = useSettings();
  useBack(onExit);
  return (
    <Screen>
      <T v="title">Impostazioni</T>

      <Choice
        label="Suono dell’allarme"
        hint="Comincia piano e cresce in 20 secondi."
        value={v.sound}
        onChange={(x: Settings['sound']) => {
          setSetting('sound', x);
          guardia.setSound(x);
          guardia.testAlarm();
        }}
        options={[
          { value: 'carillon', label: 'Carillon' },
          { value: 'dindon', label: 'Din don' },
          { value: 'gocce', label: 'Gocce' },
        ]}
      />
      <Choice
        label="Suona se l’audio manca per"
        value={v.alarmAfter}
        onChange={(x: Settings['alarmAfter']) => setSetting('alarmAfter', x)}
        options={[
          { value: '10', label: '10 secondi' },
          { value: '20', label: '20 secondi' },
          { value: '30', label: '30 secondi' },
        ]}
      />
      <Choice
        label="Registra"
        hint={RECORD_HINT[v.record]}
        value={v.record}
        onChange={(x: Settings['record']) => setSetting('record', x)}
        options={RECORD_OPTIONS}
      />
      <Choice
        label="Copia i rumori sul telefono del genitore"
        value={v.copyClips ? 'si' : 'no'}
        onChange={(x) => setSetting('copyClips', x === 'si')}
        options={[
          { value: 'si', label: 'Da soli' },
          { value: 'no', label: 'Solo se li apro' },
        ]}
      />
      <Choice
        label="Elimina le registrazioni dopo"
        value={v.keepDays}
        onChange={(x: Settings['keepDays']) => setSetting('keepDays', x)}
        options={[
          { value: '1', label: '1 giorno' },
          { value: '7', label: '7 giorni' },
          { value: '30', label: '30 giorni' },
        ]}
      />
      <View style={{ marginTop: 'auto' }}>
        <Button label="Fatto" onPress={onExit} />
      </View>
    </Screen>
  );
}

export const RECORD_OPTIONS: { value: Settings['record']; label: string }[] = [
  { value: 'no', label: 'No' },
  { value: 'clip', label: 'Solo i rumori' },
  { value: 'full', label: 'Tutto' },
];

export const RECORD_HINT: Record<Settings['record'], string> = {
  no: 'Non salva nulla.',
  clip: 'Salva da 10 secondi prima di ogni rumore a 15 secondi dopo.',
  full: 'Salva tutta la sessione sul telefono del bimbo: circa 500 MB l’ora con il video.',
};
