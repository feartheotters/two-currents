/* A button for playing with. It acts the moment a thumb lands on it, whatever the other thumb is doing. */

import { useEffect, useRef, useState, type ReactNode } from 'react';

interface ThumbButtonProps {
  label: string;
  onPress: () => void;
  /** For a button that is held down. Also called if it goes away while a thumb is on it. */
  onRelease?: () => void;
  className: string;
  disabled?: boolean;
  children: ReactNode;
}

/** Phones send a click only when one finger is down, so with a thumb on the stick a click never comes. */
export function ThumbButton({ label, onPress, onRelease, className, disabled = false, children }: ThumbButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [down, setDown] = useState(false);
  // Stops the click that would follow the touch; it would land on whatever the press has just opened.
  useEffect(() => {
    const element = button.current;
    const stop = (event: TouchEvent): void => event.preventDefault();
    element?.addEventListener('touchstart', stop, { passive: false });
    return () => element?.removeEventListener('touchstart', stop);
  }, []);
  const letUp = useRef<(() => void) | null>(null);
  const release = (): void => {
    setDown(false);
    letUp.current?.();
    letUp.current = null;
  };
  useEffect(() => () => letUp.current?.(), []);
  return (
    <button
      ref={button}
      aria-label={label}
      disabled={disabled}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return;
        setDown(true);
        letUp.current = onRelease ?? null;
        onPress();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      // A click with no pointer behind it is a keyboard or a screen reader.
      onClick={(event) => {
        if (event.detail !== 0) return;
        onPress();
        if (onRelease) window.setTimeout(onRelease, 700);
      }}
      className={`${className} ${down ? 'scale-90' : ''}`}
    >
      {children}
    </button>
  );
}
