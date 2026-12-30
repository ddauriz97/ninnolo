import { memo } from 'react';
import { View } from 'react-native';
import qrcode from 'qrcode-generator';

/** Disegna il QR con rettangoli, unendo i moduli neri vicini. */
export const QrCode = memo(function QrCode({ value, size }: { value: string; size: number }) {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  const cell = Math.floor(size / (n + 8));
  const bars = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue;
      const from = x;
      while (x + 1 < n && qr.isDark(y, x + 1)) x++;
      bars.push(
        <View
          key={`${y}-${from}`}
          style={{
            position: 'absolute',
            left: (from + 4) * cell,
            top: (y + 4) * cell,
            width: (x - from + 1) * cell,
            height: cell,
            backgroundColor: '#000',
          }}
        />,
      );
    }
  }
  const side = (n + 8) * cell;
  return (
    <View
      accessible
      accessibilityLabel="Codice QR per collegare il telefono del genitore"
      style={{ width: side, height: side, backgroundColor: '#fff', borderRadius: 8 }}
    >
      {bars}
    </View>
  );
});
