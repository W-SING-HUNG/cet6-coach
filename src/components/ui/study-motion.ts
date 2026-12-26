"use client";

import { animate } from "motion/mini";
import { useLayoutEffect, useRef } from "react";

type Frames = { transform?: string[]; opacity?: number[] };
type Stop = () => void;

function motionPreference() {
  if (typeof window.matchMedia !== "function" || document.hidden) return;
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (preference.matches || typeof preference.addEventListener !== "function") return;
  return preference;
}

/** Only decorate an already committed state. The final layout and copy belong to React. */
export function playMotion(node: HTMLElement, frames: Frames, duration = .26, delay = 0): Stop | undefined {
  const preference = motionPreference();
  if (!preference || typeof node.animate !== "function") return;
  const control = animate(node, frames, { duration, delay, ease: [.22, 1, .36, 1] });
  let active = true;
  function finish() {
    if (!active) return;
    active = false;
    preference?.removeEventListener("change", cancel);
    // Mini commits the last frame inline. Release it so future hover/focus styles still work.
    if (frames.transform) node.style.removeProperty("transform");
    if (frames.opacity) node.style.removeProperty("opacity");
  }
  function cancel() {
    if (!active) return;
    control.cancel();
    finish();
  }
  preference.addEventListener("change", cancel, { once: true });
  void control.finished.then(finish, finish);
  return cancel;
}

/** Each choice keeps an invisible marker in place. Move only the selected marker, never the hit target. */
export function useSelectionMotion(layout: "linear" | "grid" = "linear") {
  const marker = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLSpanElement | null>(null);
  const stop = useRef<Stop | undefined>(undefined);
  useLayoutEffect(() => {
    const from = previous.current;
    const to = marker.current;
    if (from === to) return;
    previous.current = to;
    // Read the visible position before cancelling an interrupted transition.
    const start = to && from?.isConnected && motionPreference() && from.getBoundingClientRect();
    stop.current?.();
    if (!to || !start || !start.width) return;
    const end = to.getBoundingClientRect();
    if (!end.width) return;
    const x = start.left - end.left + (start.width - end.width) / 2;
    const y = start.top - end.top + (start.height - end.height) / 2;
    if (!x && !y) return;
    // Tracing a line across unrelated calendar cells would conceal other dates.
    if (layout === "grid" && (Math.abs(y) > end.height / 2 || Math.abs(x) > end.width * 1.5)) {
      stop.current = playMotion(to, { transform: ["scale(.9)", "none"], opacity: [.3, 1] }, .2);
      return;
    }
    stop.current = playMotion(to, {
      transform: [`translate(${x}px, ${y}px) scaleX(${start.width / end.width})`, "none"],
    }, .3);
  });
  useLayoutEffect(() => () => stop.current?.(), []);
  return marker;
}

/** Leave initial render, ordinary re-renders and unchanged values alone. */
export function useValueMotion<T extends HTMLElement>(value: string | number) {
  const ref = useRef<T>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = value;
    if (!ref.current || value === old) return;
    return playMotion(ref.current, {
      opacity: [.55, 1],
      transform: [`translateY(${value < old ? -5 : 5}px)`, "none"],
    }, .2);
  }, [value]);
  return ref;
}
