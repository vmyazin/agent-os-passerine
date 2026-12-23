'use client';
import { useSyncExternalStore } from 'react';

// Server-rendered controls that depend on JS must wait for their handlers.
const subscribe = () => () => {};
export function useClientReady() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
