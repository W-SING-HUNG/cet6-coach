"use client";

import type { Ref } from "react";
import { useSelectionMotion } from "./study-motion";

/** Local views use pressed buttons. Views with their own URL remain links. */
export function ViewSwitcher<Key extends string>({ label, options, selected, onSelect, selectedRef }: {
  label: string;
  options: readonly (readonly [Key, string])[];
  selected: Key;
  onSelect: (value: Key) => void;
  selectedRef?: Ref<HTMLButtonElement>;
}) {
  const marker = useSelectionMotion();
  return (
    <div role="group" aria-label={label} className="view-switcher">
      {options.map(([key, name]) => (
        <button key={key} type="button" ref={selected === key ? selectedRef : undefined}
          aria-pressed={selected === key} onClick={() => onSelect(key)}>
          <span className="selection-mark" aria-hidden ref={selected === key ? marker : undefined} />
          {name}
        </button>
      ))}
    </div>
  );
}
