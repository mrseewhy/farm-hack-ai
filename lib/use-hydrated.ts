"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// Keep native password submissions disabled until React owns the form.
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}
