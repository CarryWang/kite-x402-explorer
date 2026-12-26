import { useState, type SetStateAction } from 'react';
import type { ServiceManifest } from '../types/service.js';

// The builder is unmounted whenever another view is open (including the
// playground it sends the user to), so the draft is kept outside the component
// for the life of the page. A reload starts from the template again.
let savedDraft: ServiceManifest | null = null;

let savedPreset: ServiceManifest | null = null;

// Removing and re-adding optional fields can change key order without changing the draft.
export function draftSnapshot(manifest: ServiceManifest): string {
  return JSON.stringify(manifest, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

export function useBuilderDraft(initial: ServiceManifest) {
  const [draft, setDraft] = useState<ServiceManifest>(() => savedDraft ?? initial);

  const updateDraft = (next: SetStateAction<ServiceManifest>) =>
    setDraft((previous) => {
      savedDraft = typeof next === 'function' ? next(previous) : next;
      return savedDraft;
    });

  const applyPreset = (next: ServiceManifest) => {
    savedPreset = next;
    updateDraft(structuredClone(next));
  };

  return [draft, updateDraft, savedPreset ?? initial, applyPreset] as const;
}
