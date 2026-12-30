import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** Tasto o gesto "indietro" di Android. */
export function useBack(action: () => void) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      action();
      return true;
    });
    return () => sub.remove();
  });
}
