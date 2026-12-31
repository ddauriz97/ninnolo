import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, Linking, Pressable, Text, Vibration, View } from 'react-native';
import { ParentControls, ParentView } from '../parentMonitor';
import { Song } from '../core/room';
import { t } from '../i18n';
import { Settings, setSetting, useSettings } from '../settings';
import { Icon, IconName } from './icons';
import { Button, Choice, Sheet, T, s, script, useTheme } from './kit';

/** Vero se lo schermo viene letto ad alta voce: lì tenere premuto non funziona. */
export function useReader() {
  const [reader, setReader] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);
  return reader;
}

const needMic = () =>
  Alert.alert(t('micForTalk'), undefined, [
    { text: t('cancel'), style: 'cancel' },
    { text: t('openSettings'), onPress: () => Linking.openSettings() },
  ]);

function Tool(p: {
  icon: IconName;
  label: string;
  on?: boolean;
  faded?: boolean;
  hint?: string;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
}) {
  const theme = useTheme();
  const color = p.on ? theme.bg : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityHint={p.hint}
      accessibilityState={{ selected: !!p.on }}
      onPress={p.onPress}
      onPressIn={p.onPressIn}
      onPressOut={p.onPressOut}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 64,
        borderRadius: 14,
        paddingVertical: 8,
        paddingHorizontal: 4,
        gap: 3,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: p.on ? theme.text : theme.fill,
        opacity: p.faded ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <Icon name={p.icon} color={color} />
      <Text style={[s.small, script(), { fontSize: 14, lineHeight: 18, fontWeight: '600', color }]}>{p.label}</Text>
    </Pressable>
  );
}

/** Parlare al bimbo, ninna nanna e luce: tutto da lontano. */
export function RoomTools(p: { view: ParentView; controls: ParentControls | null; onLullaby: () => void }) {
  const { view, controls } = p;
  const reader = useReader();
  const [talking, setTalking] = useState(false);
  const [hint, setHint] = useState<'talkHint' | 'lightNeeds' | null>(null);
  const [since, setSince] = useState(0);
  // Se la schermata sparisce mentre si parla, il microfono si chiude.
  useEffect(() => () => void controls?.talk(false), [controls]);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), 5000);
    return () => clearTimeout(timer);
  }, [hint]);
  if (!view.tools) return <T v="soft">{t('needsUpdate')}</T>;

  const start = async () => {
    setSince(Date.now());
    setHint(null);
    setTalking(true);
    Vibration.vibrate(20);
    if (await controls?.talk(true)) return;
    setTalking(false);
    needMic();
  };
  const stop = () => {
    setTalking(false);
    controls?.talk(false);
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Tool
          icon="mic"
          label={t('talk')}
          hint={reader ? undefined : t('talkHint')}
          on={talking}
          onPressIn={reader ? undefined : start}
          onPressOut={reader ? undefined : stop}
          onPress={() => {
            if (reader) (talking ? stop : start)();
            // Un tocco breve non basta per parlare: si spiega come si fa.
            else if (Date.now() - since < 500) setHint('talkHint');
          }}
        />
        <Tool icon="note" label={t('lullaby')} on={!!view.lull} onPress={p.onLullaby} />
        <Tool
          icon="lamp"
          label={t('light')}
          on={!!view.light}
          faded={view.light === null}
          onPress={() => (view.light === null ? setHint('lightNeeds') : controls?.setLight(!view.light))}
        />
      </View>
      {(talking || hint) && (
        <T v="soft" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
          {t(talking ? 'talking' : hint!)}
        </T>
      )}
    </View>
  );
}

export function LullabySheet(p: { view: ParentView; controls: ParentControls | null; onClose: () => void }) {
  const { view, controls } = p;
  const { song, songMin, autoSong, voiceId } = useSettings();
  const [recording, setRecording] = useState(false);
  useEffect(() => controls?.syncSong(), [song, songMin, autoSong, voiceId]);
  useEffect(() => () => void controls?.recordVoice(false), [controls]);
  useEffect(() => {
    // Dopo un minuto la registrazione si chiude da sola.
    if (voiceId) setRecording(false);
  }, [voiceId]);
  const record = async () => {
    if (recording) {
      setRecording(false);
      controls?.recordVoice(false);
      return;
    }
    setRecording(true);
    if (await controls?.recordVoice(true)) return;
    setRecording(false);
    needMic();
  };
  const mine = song === 'voice';
  const ready = !mine || (!!voiceId && !recording && !view.voiceSending);
  return (
    <Sheet title={t('lullaby')} onClose={p.onClose}>
      <Choice<Song>
        label={t('lullWhat')}
        value={song}
        onChange={(v) => setSetting('song', v)}
        options={[
          { value: 'brahms', label: t('lullBrahms') },
          { value: 'noise', label: t('lullNoise') },
          { value: 'voice', label: t('lullVoice') },
        ]}
      />
      {mine && (
        <View style={{ gap: 10 }}>
          <T v="soft">{t(view.voiceSending ? 'voiceSending' : 'lullVoiceHint')}</T>
          <Button
            plain={!recording}
            accent={recording}
            icon="mic"
            label={t(recording ? 'voiceRecording' : voiceId ? 'voiceAgain' : 'voiceRecord')}
            onPress={record}
          />
        </View>
      )}
      <Choice<Settings['songMin']>
        label={t('lullStops')}
        value={songMin}
        onChange={(v) => setSetting('songMin', v)}
        options={(['10', '20', '40'] as const).map((n) => ({ value: n, label: t('minutes', { minutes: Number(n) }) }))}
      />
      <Choice
        label={t('lullAuto')}
        hint={t('lullAutoHint')}
        value={autoSong ? 'si' : 'no'}
        onChange={(v) => setSetting('autoSong', v === 'si')}
        options={[
          { value: 'no', label: t('no') },
          { value: 'si', label: t('yes') },
        ]}
      />
      {view.lull ? (
        <Button label={t('lullStop')} onPress={() => controls?.hush()} />
      ) : (
        <Button label={t('lullStart')} disabled={!ready} onPress={() => controls?.sing()} />
      )}
    </Sheet>
  );
}
