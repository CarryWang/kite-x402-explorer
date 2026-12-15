import { useState, type SetStateAction } from 'react';
import type { ServiceManifest } from '../types/service.js';

// The builder is unmounted whenever another view is open (including the
// playground it sends the user to), so the draft is kept outside the component
// for the life of the page. A reload starts from the template again.
let savedDraft: ServiceManifest | null = null;

export function useBuilderDraft(initial: ServiceManifest) {
  const [draft, setDraft] = useState<ServiceManifest>(() => savedDraft ?? initial);

  const updateDraft = (next: SetStateAction<ServiceManifest>) =>
    setDraft((previous) => {
      savedDraft = typeof next === 'function' ? next(previous) : next;
      return savedDraft;
    });

  return [draft, updateDraft] as const;
}
