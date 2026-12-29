import { useEffect, useId, useRef, useState } from "react";
import type { LyricsProvider } from "./lib/native";
import type { LyricsSourceChoice } from "./lib/lyrics/sources";

/**
 * The source picker, drawn as part of the app rather than as a browser dropdown.
 *
 * A native `<select>` opens the operating system's own menu, which lands on a designed panel as
 * a grey box from another program. This is the same control with the app's own face: a trigger
 * that reads like a tab, and a list that opens under it with the sheet's type and the ink
 * treatment the rest of the app uses for the chosen thing.
 *
 * It is a listbox, not a menu, so it keeps the keyboard contract a listbox has: arrows move, Home
 * and End jump, Enter and Space choose, Escape closes without choosing, and focus returns to the
 * trigger either way.
 */
export function LyricsSourcePicker({
  choice, providers, onChange, defaultOpen = false,
}: {
  choice: LyricsSourceChoice;
  providers: readonly LyricsProvider[];
  onChange: (choice: LyricsSourceChoice) => void;
  /** Only for the stills: a shot cannot click, and an unopened list has never been seen. */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [active, setActive] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const options: LyricsSourceChoice[] = ["auto", ...providers];
  const label = (value: LyricsSourceChoice) => (value === "auto" ? "Automatic" : value);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.indexOf(choice)));
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // options is derived from providers, which do not change while the panel is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const choose = (value: LyricsSourceChoice) => {
    onChange(value);
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="source-picker" ref={wrapper}>
      <button
        type="button"
        className="source-trigger"
        ref={trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {label(choice)}
      </button>

      {open ? (
        <ul
          className="source-list"
          id={listId}
          role="listbox"
          aria-label="Lyrics source"
          tabIndex={-1}
          ref={(element) => element?.focus()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              trigger.current?.focus();
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((index) => (index + step + options.length) % options.length);
              return;
            }
            if (event.key === "Home" || event.key === "End") {
              event.preventDefault();
              setActive(event.key === "Home" ? 0 : options.length - 1);
              return;
            }
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              const value = options[active];
              if (value) choose(value);
            }
          }}
        >
          {options.map((value, index) => (
            <li
              key={value}
              role="option"
              aria-selected={value === choice}
              className={index === active ? "is-active" : undefined}
              onPointerEnter={() => setActive(index)}
              onClick={() => choose(value)}
            >
              {label(value)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
