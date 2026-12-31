import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/** I pannelli aperti sopra la schermata, dal più vecchio. */
const sheets: (() => void)[] = [];
let sheetClosedAt = 0;

/**
 * Mentre un pannello si apre o si chiude, Android può dare "indietro" alla schermata sotto,
 * dove vuol dire smettere di ascoltare: vale invece per il pannello.
 */
export function useSheetBack(onClose: () => void) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const close = () => latest.current();
    sheets.push(close);
    return () => {
      sheets.splice(sheets.indexOf(close), 1);
      sheetClosedAt = Date.now();
    };
  }, []);
}

/**
 * Tasto o gesto "indietro" di Android. Vale la schermata aperta per ultima: per questo ci si
 * iscrive una volta sola, altrimenti ogni aggiornamento di quella sotto la rimetterebbe davanti.
 */
export function useBack(action: () => void) {
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const sheet = sheets[sheets.length - 1];
      if (sheet) sheet();
      else if (Math.abs(Date.now() - sheetClosedAt) > 700) latest.current();
      return true;
    });
    return () => sub.remove();
  }, []);
}
