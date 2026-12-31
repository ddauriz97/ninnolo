import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { t as text } from '../i18n';
import { Summary, cleanSessions, deleteSession, listSessions } from '../recordings';
import { getSettings } from '../settings';
import { Night } from './Night';
import { Review } from './Review';
import { Strip } from './Strip';
import { Art } from './art';
import { length, noises, sessionTitle, size } from './format';
import { Icon } from './icons';
import { Back, Bar, Head, Page, T, useTheme } from './kit';
import { KEEP } from './SettingsScreen';
import { useBack } from './useBack';

export function RecordingsScreen({ onExit }: { onExit: () => void }) {
  const [items, setItems] = useState<Summary[] | null>(null);
  const [open, setOpen] = useState<Summary | null>(null);
  const [playAt, setPlayAt] = useState<number | null>(null);
  const load = () =>
    listSessions()
      .then(setItems)
      .catch(() => setItems([]));
  useEffect(() => {
    cleanSessions(Number(getSettings().keepDays))
      .catch(() => {})
      .then(load);
  }, []);
  useBack(onExit);

  if (open && playAt !== null)
    return <Review log={open.saved} startAt={playAt} exitLabel={text('back')} onExit={() => setPlayAt(null)} />;
  if (open)
    return (
      <Night
        log={open.saved}
        own={open.saved.role === 'baby'}
        backLabel={text('recordings')}
        onExit={() => setOpen(null)}
        onPlay={setPlayAt}
        onDelete={() =>
          Alert.alert(text('askDelete'), text('askDeleteHint'), [
            { text: text('cancel'), style: 'cancel' },
            {
              text: text('delete'),
              style: 'destructive',
              onPress: () => {
                deleteSession(open.saved.id);
                setOpen(null);
                load();
              },
            },
          ])
        }
      />
    );

  const empty = items?.length === 0;
  return (
    <Page
      top={
        <Bar>
          <Back onPress={onExit} />
        </Bar>
      }
      left={
        <>
          <Head title={text('recordings')}>{empty ? text('noRecordings') : undefined}</Head>
          {empty && (
            <View style={{ height: 210, borderRadius: 22, overflow: 'hidden' }}>
              <Art name="baby" />
            </View>
          )}
          {!!items?.length && (
            <T v="soft">{text('recordingsHint', { days: text(KEEP[getSettings().keepDays]) })}</T>
          )}
        </>
      }
      right={
        <View>
          {items?.map((x) => (
            <Item key={x.saved.id} item={x} onOpen={() => setOpen(x)} />
          ))}
        </View>
      }
    />
  );
}

function Item({ item: { saved, bytes }, onOpen }: { item: Summary; onOpen: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => ({
        paddingVertical: 14,
        gap: 8,
        borderBottomWidth: 1,
        borderColor: t.fill,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <T v="place" style={{ flexShrink: 1 }}>
          {sessionTitle(saved)}
        </T>
        <Icon name="forward" color={t.soft} />
      </View>
      <Strip log={saved} height={34} bars={60} />
      <T v="soft">
        {text('sessionDetail', {
          length: length(saved.levels.length),
          noises: noises(saved.events.length),
          size: bytes ? size(bytes) : text('noFilms'),
        })}
      </T>
    </Pressable>
  );
}
