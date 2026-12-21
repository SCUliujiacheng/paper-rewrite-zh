import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Copy } from '../i18n';
import type { Block } from '../useWordQueue';
import { readEdits, serializeWord, type WordDraft, type WordSnapshot } from '../wordDraft';

const prefix = 'paper-rewrite.word.v1.';
type Local = string | null | undefined;
type Failure = 'conflict' | 'save' | 'delete' | null;

function read(key:string): Local {
  try { return localStorage.getItem(key); }
  catch { return undefined; }
}

interface Props {
  t:Copy;
  blocks:Block[];
  snapshot:WordSnapshot;
  busy:boolean;
  active:boolean;
  onRestore:(data:WordDraft)=>boolean;
}

// Mounted once per opened original. Recovery never reopens a file, accepts
// a suggestion or starts a generation queue by itself.
export function WordRecovery({t,blocks,snapshot,busy,active,onRestore}:Props) {
  const key=prefix+snapshot.sha256;
  const [local,setLocal]=useState(()=>read(key));
  const expected=useRef(local);
  const [enabled,setEnabled]=useState(false);
  const [writing,setWriting]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [failure,setFailure]=useState<Failure>(null);
  const available=!!navigator.locks?.request && local!==undefined;
  const exists=typeof local==='string';
  const saved=useMemo(()=>{
    if (!exists) return null;
    try {
      const draft=readEdits({blocks,sha256:snapshot.sha256},local);
      const {savedAt}=JSON.parse(local);
      if (!Number.isSafeInteger(savedAt) || !Number.isFinite(new Date(savedAt).getTime())) return null;
      return {draft,when:new Date(savedAt).toLocaleString()};
    } catch { return null; }
  },[local,blocks,snapshot.sha256,exists]);

  function record(raw:Local) {
    expected.current=raw;
    setLocal(raw);
  }
  function conflict(raw:Local) {
    setEnabled(false);
    setWriting(false);
    setFailure('conflict');
    record(raw);
  }

  useEffect(()=>{
    function changed(event:StorageEvent) {
      if (event.key!==null && event.key!==key) return;
      const current=read(key);
      if (current!==expected.current) conflict(current);
    }
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[key]);

  useLayoutEffect(()=>{
    if (!enabled || !available) return;
    const version=expected.current;
    // Do not persist the document fingerprint before there is work to save.
    if (expected.current===null && !snapshot.edits.length && !snapshot.terms
      && !snapshot.proposals.length && !snapshot.queued.length) {
      setWriting(false);
      return;
    }
    let stale=false;
    setWriting(true);
    const timer=window.setTimeout(async()=>{
      try {
        const raw=serializeWord(snapshot,Date.now());
        // Delivery order of storage events is not a lock. Compare again in
        // the critical section so simultaneous tabs cannot lose a revision.
        await navigator.locks.request(key,()=>{
          if (stale || version!==expected.current) return;
          const current=localStorage.getItem(key);
          if (current!==version) { conflict(current);return; }
          localStorage.setItem(key,raw);
          record(raw);
          setWriting(false);
        });
      } catch {
        if (stale) return;
        setEnabled(false);
        setWriting(false);
        setFailure('save');
      }
    },220);
    return ()=>{stale=true;window.clearTimeout(timer);};
  },[available,enabled,key,snapshot]);

  async function erase() {
    if (!available || !window.confirm(t.wordLocalDeleteConfirm)) return;
    const version=local;
    setEnabled(false);
    setWriting(false);
    setDeleting(true);
    try {
      await navigator.locks.request(key,()=>{
        const current=localStorage.getItem(key);
        if (current!==version) { conflict(current);return; }
        localStorage.removeItem(key);
        record(null);
        setFailure(null);
      });
    } catch { setFailure('delete'); }
    finally { setDeleting(false); }
  }

  function restore() {
    const current=read(key);
    if (current!==local) { conflict(current);return; }
    if (!saved || !onRestore(saved.draft)) return;
    setFailure(null);
    setEnabled(available);
  }

  function enable() {
    if (exists && !window.confirm(t.wordLocalReplaceConfirm)) return;
    setFailure(null);
    setEnabled(true);
  }

  if (!active) return null;
  const alert=failure==='conflict' ? t.wordLocalConflict : failure==='delete' ? t.wordLocalDeleteError
    : failure==='save' ? t.wordLocalError : exists && !saved ? t.wordLocalInvalid : '';
  return <aside className="word-cache" aria-label={t.wordLocal}>
    <div className="word-actions">
      {!enabled && saved && <button disabled={busy || deleting} onClick={restore}>
        {available ? t.wordLocalRestore : t.wordLocalRead}
      </button>}
      {!enabled && available && (!exists || !!(snapshot.edits.length || snapshot.terms ||
        snapshot.queued.length || snapshot.proposals.length)) &&
        <button disabled={deleting} onClick={enable}>{exists ? t.wordLocalReplace : t.wordLocalEnable}</button>}
      {enabled && <button onClick={()=>{setEnabled(false);setWriting(false);}}>{t.wordLocalPause}</button>}
      {exists && available && <button disabled={deleting} onClick={erase}>{t.wordLocalDelete}</button>}
      {!alert && <span role="status">{writing ? t.wordLocalSaving : enabled && !saved ? t.wordLocalReady :
        saved ? (enabled ? t.wordLocalSaved : t.wordLocalFound)+' · '+saved.when : ''}</span>}
    </div>
    {alert && <p role="alert">{alert}</p>}
    <p className="word-note">{available ? t.wordLocalHint : t.wordLocalUnavailable}</p>
  </aside>;
}

// Clean up even if the original file is no longer available. Delete only
// the exact records present at confirmation. A newer edit must survive.
export function ClearWordRecovery({t}:{t:Copy}) {
  const [status,setStatus]=useState<'empty'|'cleared'|'failed'|'busy'|null>(null);
  async function clear() {
    try {
      const versions=Object.keys(localStorage).filter(k=>k.startsWith(prefix) && /^[a-f0-9]{64}$/.test(k.slice(prefix.length)))
        .map(k=>[k,localStorage.getItem(k)] as const);
      if (!versions.length) { setStatus('empty');return; }
      if (!window.confirm(t.wordLocalClearConfirm+' ('+versions.length+')')) return;
      setStatus('busy');
      let changed=false;
      for (const [key,value] of versions) {
        await navigator.locks.request(key,()=>{
          if (localStorage.getItem(key)===value) localStorage.removeItem(key);
          else changed=true;
        });
      }
      setStatus(changed ? 'failed' : 'cleared');
    } catch { setStatus('failed'); }
  }
  return <div className="word-actions">
    <button disabled={status==='busy'} onClick={clear}>{t.wordLocalClear}</button>
    {status==='failed' ? <span role="alert">{t.wordLocalDeleteError}</span> :
      <span role="status">{status==='empty' ? t.wordLocalEmpty : status==='cleared' ? t.wordLocalCleared : ''}</span>}
  </div>;
}
