/** On/off interface preference kept in localStorage. */
import { useState } from 'react';

export function useStoredFlag(key: string, initial: boolean): [boolean, () => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? initial : saved === '1';
    } catch {
      return initial;
    }
  });
  const toggle = () => {
    setValue(!value);
    try {
      localStorage.setItem(key, value ? '0' : '1');
    } catch {
      // Private mode: the choice lasts until the app closes.
    }
  };
  return [value, toggle];
}
