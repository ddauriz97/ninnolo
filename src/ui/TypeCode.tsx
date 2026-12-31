import { useEffect, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { CODE_LENGTH, parseCode } from '../core/code';
import { Found, findBaby } from '../findBaby';
import { TextKey, t } from '../i18n';
import { Back, Bar, Button, Head, Notice, Page, s, useTheme } from './kit';

const PROBLEM: Record<Extract<Found, string>, TextKey> = {
  wrong: 'codeWrong',
  nobody: 'codeNobody',
  offline: 'codeOffline',
};

/** Per i dispositivi senza fotocamera: le 8 cifre al posto del QR. */
export function TypeCode({ onCode, onExit }: { onCode: (c: string) => void; onExit: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const search = async (typed: string) => {
    if (busy) return;
    const digits = parseCode(typed);
    if (!digits) return setProblem('needDigits');
    setBusy(true);
    setProblem(null);
    const found = await findBaby(digits, () => gone.current).catch((): Found => 'nobody');
    if (gone.current) return;
    if (typeof found === 'object') return onCode(found.pairing);
    setBusy(false);
    setProblem(PROBLEM[found]);
  };

  return (
    <Page
      top={
        <Bar>
          <Back onPress={onExit} />
        </Bar>
      }
      left={<Head title={t('typeCode')}>{t('typeCodeHint')}</Head>}
      right={
        <>
          <Field
            value={text}
            onChange={(v) => {
              setText(v);
              setProblem(null);
              if (v !== text && v.length === CODE_LENGTH) search(v);
            }}
            editable={!busy}
          />
          {problem && <Notice>{t(problem)}</Notice>}
          {/* Subito sotto il campo: più in basso lo coprirebbe la tastiera, che su iPhone non ha Invio. */}
          <Button label={busy ? t('searching') : t('connect')} onPress={() => search(text)} />
        </>
      }
    />
  );
}

function Field(p: { value: string; onChange: (t: string) => void; editable: boolean }) {
  const theme = useTheme();
  return (
    <TextInput
      accessibilityLabel={t('codeField')}
      value={p.value}
      // Niente spazio aggiunto mentre si scrive: scrivendo in fretta si perderebbero cifre.
      onChangeText={(v) => p.onChange(v.replace(/\D/g, '').slice(0, CODE_LENGTH))}
      editable={p.editable}
      keyboardType="number-pad"
      autoComplete="off"
      autoFocus
      placeholder="00000000"
      placeholderTextColor={theme.line}
      style={[
        s.title,
        {
          color: theme.text,
          backgroundColor: theme.fill,
          borderRadius: 14,
          minHeight: 76,
          paddingHorizontal: 20,
          textAlign: 'center',
          fontVariant: ['tabular-nums'],
          letterSpacing: 4,
        },
      ]}
    />
  );
}
