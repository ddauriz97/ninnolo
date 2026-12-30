import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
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
        exitLabel="Indietro"
        onExit={() => setOpen(null)}
      />
    );
  }

  const remove = (x: Summary) =>
    Alert.alert('Eliminare questa sessione?', sessionTitle(x.saved), [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina',
        style: 'destructive',
        onPress: () => {
          deleteSession(x.saved.id);
          load();
        },
      },
    ]);

  return (
    <Screen>
      <T v="title">Registrazioni</T>
      {items?.length === 0 && (
        <T>Qui trovi le sessioni salvate. I filmati restano sui tuoi telefoni, non vanno su internet.</T>
      )}
      <View>
        {items?.map((x) => (
          <Row key={x.saved.id} item={x} onOpen={() => setOpen(x)} onRemove={() => remove(x)} />
        ))}
      </View>
      <View style={{ marginTop: 'auto' }}>
        <Button label="Indietro" plain onPress={onExit} />
      </View>
    </Screen>
  );
}

function Row({ item, onOpen, onRemove }: { item: Summary; onOpen: () => void; onRemove: () => void }) {
  const t = useTheme();
  const { saved, bytes } = item;
  const minutes = Math.max(1, Math.round(saved.levels.length / 60));
  const length = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  const noises = saved.events.length === 1 ? '1 rumore' : `${saved.events.length} rumori`;
  const size = bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: t.line }}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1, paddingVertical: 14 }}>
        <T v="heading">{sessionTitle(saved)}</T>
        <T v="soft">{`${length}, ${noises}, ${bytes ? size : 'nessun filmato'}`}</T>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onRemove} style={{ padding: 14 }}>
        <T v="soft">Elimina</T>
      </Pressable>
    </View>
  );
}
