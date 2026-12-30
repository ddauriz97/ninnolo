import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { t as text } from '../i18n';
import { Summary, cleanSessions, deleteSession, listSessions } from '../recordings';
import { getSettings } from '../settings';
import { Button, Screen, T, useTheme } from './kit';
import { Review, sessionTitle } from './Review';
import { useBack } from './useBack';

export function RecordingsScreen({ onExit }: { onExit: () => void }) {
  const [items, setItems] = useState<Summary[] | null>(null);
  const [open, setOpen] = useState<Summary | null>(null);
  const load = () =>
    listSessions()
      .then(setItems)
      .catch(() => setItems([]));
  useEffect(() => {
    cleanSessions(Number(getSettings().keepDays))
      .catch(() => {})
      .then(load);
  }, []);
  useBack(() => (open ? setOpen(null) : onExit()));

  if (open) {
    const { saved } = open;
    const first = saved.segments[0];
    const event = saved.events.find((e) => saved.segments.some((s) => e.start >= s.start && e.start < s.end));
    return (
      <Review
        title={sessionTitle(saved)}
        log={saved}
        startAt={event ? Math.max(0, event.start - 5000) : (first?.start ?? 0)}
        exitLabel={text('back')}
        onExit={() => setOpen(null)}
      />
    );
  }

  const remove = (x: Summary) =>
    Alert.alert(text('askDelete'), sessionTitle(x.saved), [
      { text: text('cancel'), style: 'cancel' },
      {
        text: text('delete'),
        style: 'destructive',
        onPress: () => {
          deleteSession(x.saved.id);
          load();
        },
      },
    ]);

  return (
    <Screen>
      <T v="title">{text('recordings')}</T>
      {items?.length === 0 && (
        <T>{text('noRecordings')}</T>
      )}
      <View>
        {items?.map((x) => (
          <Row key={x.saved.id} item={x} onOpen={() => setOpen(x)} onRemove={() => remove(x)} />
        ))}
      </View>
      <View style={{ marginTop: 'auto' }}>
        <Button label={text('back')} plain onPress={onExit} />
      </View>
    </Screen>
  );
}

function Row({ item, onOpen, onRemove }: { item: Summary; onOpen: () => void; onRemove: () => void }) {
  const t = useTheme();
  const { saved, bytes } = item;
  const minutes = Math.max(1, Math.round(saved.levels.length / 60));
  const length =
    minutes < 60 ? text('minutes', { minutes }) : text('hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  const count = saved.events.length;
  const noises = count === 1 ? text('oneNoise') : text('manyNoises', { count });
  const size = bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: t.line }}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1, paddingVertical: 14 }}>
        <T v="heading">{sessionTitle(saved)}</T>
        <T v="soft">{text('sessionDetail', { length, noises, size: bytes ? size : text('noFilms') })}</T>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onRemove} style={{ padding: 14 }}>
        <T v="soft">{text('delete')}</T>
      </Pressable>
    </View>
  );
}
