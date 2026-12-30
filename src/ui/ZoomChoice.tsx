import { MAX_ZOOM } from '../core/rtc';
import { t } from '../i18n';
import { Choice } from './kit';

const STEPS = Array.from({ length: MAX_ZOOM }, (_, i) => String(i + 1));

/** Zoom della fotocamera del bimbo: vale per tutti e anche per la registrazione. */
export function ZoomChoice({ value, onChange }: { value: number; onChange: (z: number) => void }) {
  return (
    <Choice
      label={t('zoom')}
      value={String(Math.round(value))}
      onChange={(v) => onChange(Number(v))}
      options={STEPS.map((v) => ({ value: v, label: `${v}×` }))}
    />
  );
}
