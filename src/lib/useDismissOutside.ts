import { useEffect, useRef, type FocusEvent } from 'react';

// Closes suggestions when focus or a click leaves them. While a pointer press
// is in progress nothing closes: hiding the list on blur would move the pressed
// button away and lose the click.
export function useDismissOutside<T extends HTMLElement>(close: () => void) {
  const ref = useRef<T>(null);
  const pressedOutside = useRef(false);
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    const press = (event: Event) => { pressedOutside.current = Boolean(ref.current) && !event.composedPath().includes(ref.current!); };
    const release = () => {
      if (!pressedOutside.current) return;
      pressedOutside.current = false;
      latest.current();
    };
    const reset = () => { pressedOutside.current = false; };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('click', release);
    document.addEventListener('keydown', reset, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', release);
      document.removeEventListener('keydown', reset, true);
    };
  }, []);
  function onBlur(event: FocusEvent<T>) {
    if (!pressedOutside.current && !event.currentTarget.contains(event.relatedTarget)) latest.current();
  }
  return { ref, onBlur };
}
