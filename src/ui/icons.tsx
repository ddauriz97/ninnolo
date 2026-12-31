import Svg, { Circle, Path } from 'react-native-svg';
import { I18nManager } from 'react-native';

const PATHS = {
  sound: ['M11 5 6 9H3v6h3l5 4z', 'M16 9a4 4 0 0 1 0 6', 'M19 6a8 8 0 0 1 0 12'],
  soundOff: ['M11 5 6 9H3v6h3l5 4z', 'M16 9l5 6', 'M21 9l-5 6'],
  tune: ['M4 7h9', 'M17 7h3', 'M4 17h3', 'M11 17h9'],
  expand: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  forward: ['m9 5 7 7-7 7'],
  back: ['m15 5-7 7 7 7'],
  play: ['M8 5v14l11-7z'],
  flip: ['M4 12a8 8 0 0 1 14-5l2 2', 'M20 4v5h-5', 'M20 12a8 8 0 0 1-14 5l-2-2', 'M4 20v-5h5'],
  moon: ['M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z'],
  mic: ['M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3'],
  note: ['M9 17V5l11-2v12'],
  lamp: ['M9 18h6', 'M10 21h4', 'M9 15a6 6 0 1 1 6 0z'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
};
export type IconName = keyof typeof PATHS;

const DOTS: Partial<Record<IconName, [number, number][]>> = { tune: [[15, 7], [9, 17]], note: [[7, 17], [18, 15]] };
/** Le frecce seguono il verso di lettura; gli altri disegni no. */
const TURNS: IconName[] = ['forward', 'back'];

export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  const line = { stroke: color, strokeWidth: 2.2, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={I18nManager.isRTL && TURNS.includes(name) && { transform: [{ scaleX: -1 }] }}
    >
      {PATHS[name].map((d) => (
        <Path key={d} d={d} {...line} fill={name === 'play' ? color : 'none'} />
      ))}
      {DOTS[name]?.map(([cx, cy]) => <Circle key={cx} cx={cx} cy={cy} r={2} {...line} />)}
    </Svg>
  );
}

/** Il marchio, con i colori scambiati sul tema scuro. */
export function Logo({ size, color, inside }: { size: number; color: string; inside: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Path
        d="M230 0H794A230 230 0 0 1 1024 230V794A230 230 0 0 1 794 1024H230A230 230 0 0 1 0 794V230A230 230 0 0 1 230 0z"
        fill={color}
      />
      <Path
        d="M324.6 796.2V479.4A176 176 0 0 1 676.6 479.4V558.6"
        fill="none"
        stroke={inside}
        strokeWidth={151.4}
      />
      <Circle cx={676.6} cy={697.6} r={98.6} fill={inside} />
    </Svg>
  );
}
