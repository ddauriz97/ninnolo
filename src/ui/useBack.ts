import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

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
      latest.current();
      return true;
    });
    return () => sub.remove();
  }, []);
}
