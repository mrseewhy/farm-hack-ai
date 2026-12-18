"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// Keep interactive controls disabled until React can handle user input.
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}
