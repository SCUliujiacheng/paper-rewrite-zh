import { useEffect, useState } from 'react';
import type { Language } from './types';

export const FORMAT = 'paper-rewrite/draft-v1';
export const MAX_DRAFT_BYTES = 1024 * 1024;
const SESSION = 'paper-rewrite.tab.draft.v1';

// Keep a positive list. Restoring a local file never authorizes a request or
// makes old model, detector or check results look like fresh evidence.
export interface Draft {
  format: typeof FORMAT;
  source: string;
  revision: string;
  output: string | null;
  terms: string;
  language: Language;
  candidates: number;
  comparing: boolean;
}

export function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\u0000\uD800-\uDFFF]/u.test(value);
}

export function parseDraft(raw: string): Draft {
  if (new TextEncoder().encode(raw).length > MAX_DRAFT_BYTES) throw new Error('oversized_draft');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.keys(data).length !== 8 || data.format !== FORMAT
    || !validText(data.source) || !validText(data.revision) || !validText(data.terms)
    || !(data.output === null || validText(data.output))
    || !['zh', 'en'].includes(data.language) || ![1, 2, 3].includes(data.candidates)
    || typeof data.comparing !== 'boolean') throw new Error('invalid_draft');
  return data;
}

export function serializeDraft(draft: Draft): string {
  const raw = JSON.stringify(draft);
  parseDraft(raw); // Never offer a download we cannot reopen.
  return raw;
}

export function readSession(): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION);
    return raw === null ? null : parseDraft(raw);
  } catch { return null; }
}

export function useTabRecovery(draft: Draft, restored: boolean) {
  const [enabled, setEnabled] = useState(restored);
  const [failed, setFailed] = useState(false);
  const hasDraft = !!(draft.source || draft.revision || draft.output || draft.terms);
  function changeRecovery(value: boolean) {
    setEnabled(value);
    if (!value) {
      try { window.sessionStorage.removeItem(SESSION); setFailed(false); }
      catch { setFailed(true); }
    }
  }
  useEffect(() => {
    if (!enabled) return;
    try {
      window.sessionStorage.setItem(SESSION, serializeDraft(draft));
      setFailed(false);
    } catch {
      // Never offer an out-of-date snapshot as a successful save.
      try { window.sessionStorage.removeItem(SESSION); } catch { /* storage blocked */ }
      setEnabled(false);
      setFailed(true);
    }
  }, [enabled, draft]);
  useEffect(() => {
    if (!hasDraft || enabled && !failed) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft, enabled, failed]);
  return { hasDraft, enabled, changeRecovery, failed };
}
