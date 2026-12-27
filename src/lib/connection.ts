import { useSyncExternalStore } from "react";

/**
 * Can the MindVault server be reached? lib/api/mindvault.ts reports each request that got no
 * answer or did. While there is none, the server is asked every few seconds; when it is back,
 * the pages that could not load do so by themselves (useBackAgain).
 */
export const UNREACHABLE = "MindVault can't be reached.";
/** Fired on window when the server answers again. */
export const BACK_EVENT = "mindvault:back";

const EVERY = 4_000;

let down = false;
let backCount = 0;
let timer: number | undefined;
let ping: () => Promise<boolean> = async () => false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function setPing(f: () => Promise<boolean>) {
  ping = f;
}

/** The server answered, with anything. */
export function reached() {
  if (!down) return;
  down = false;
  backCount += 1;
  window.clearInterval(timer);
  tell();
  window.dispatchEvent(new Event(BACK_EVENT));
}

/** It did not, and does not answer a second time either. */
export function unreachable() {
  if (down || typeof window === "undefined") return;
  down = true;
  timer = window.setInterval(() => void ping().then((ok) => ok && reached()), EVERY);
  tell();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useIsDown = () => useSyncExternalStore(subscribe, () => down, () => false);
/** Goes up each time the server is back. Put it in the dependencies of an effect that loads. */
export const useBackAgain = () => useSyncExternalStore(subscribe, () => backCount, () => 0);
