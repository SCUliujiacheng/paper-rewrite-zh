import { useEffect, useMemo, useRef, useState } from 'react';
import { request } from './api';
import { validText } from './drafts';
import type { Language, RewriteReport } from './types';
import { validReport } from './useWorkbench';

export interface Block { id: number; text: string; reason: string }
export type RetainedReason = 'unchanged'|'flagged'|'failed';
export interface Proposal { text?: string; report?: RewriteReport; retained?: RetainedReason }

// Summarize a withheld result once. Restoring this marker never supplies
// an old audit, a rejected candidate or a decision to accept it.
function retainedReason(report:RewriteReport):RetainedReason {
  if (report.status==='failed') return 'failed';
  const flagged=report.segments.some(s=>s.audit.blocked || s.audit.issues.length>0 ||
    s.attempts.some(a=>a.audit?.blocked || a.audit?.issues.length));
  return flagged ? 'flagged' : 'unchanged';
}
export type WordQueue = ReturnType<typeof useWordQueue>;
interface Progress {
  phase: 'idle' | 'running' | 'paused' | 'stopped' | 'failed' | 'complete';
  batch: boolean;
  done: number;
  total: number;
  current?: number;
}
const idle: Progress = {phase:'idle',batch:false,done:0,total:0};

export function badText(text: string) {
  return !validText(text) || !text.trim() || Array.from(text).length > 12000
    || /[\u0001-\u001f\u0085\u2028\u2029\ufffe\uffff]/u.test(text);
}

export function canSuggest(block: Block) {
  return !block.reason && Array.from(block.text).length <= 1000;
}

function without<T>(values: Map<number,T>, id: number) {
  const next = new Map(values);
  next.delete(id);
  return next;
}

export function useWordQueue(active:boolean, blocks:Block[] | undefined, edits:Map<number,string>) {
  const live = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<Progress>(idle);
  const [selected, setSelected] = useState(new Set<number>());
  const [results, setResults] = useState(new Map<number,Proposal>());
  const candidates = useMemo(()=>blocks?.filter(canSuggest) ?? [], [blocks]);
  const available = useMemo(()=>candidates.filter(b=>!edits.has(b.id) && !results.get(b.id)?.text),
    [candidates,edits,results]);
  const pending = useMemo(()=>available.filter(b=>selected.has(b.id)), [available,selected]);
  const ready = useMemo(()=>candidates.filter(b=>results.get(b.id)?.text), [candidates,results]);
  const retained = useMemo(()=>candidates.filter(b=>results.has(b.id) && !results.get(b.id)?.text),
    [candidates,results]);
  const running = progress.phase === 'running';
  const latestEdits = useRef(edits);
  latestEdits.current = edits;

  function abort() {
    live.current?.abort();
    live.current = null;
  }

  function pause() {
    abort();
    setProgress(p=>p.phase === 'running' ? {...p,phase:p.batch ? 'paused' : 'stopped'} : p);
  }

  useEffect(()=>{
    if (!active) pause();
    return abort;
  }, [active]);

  function reset(queued:number[] = [], proposals=new Map<number,Proposal>()) {
    abort();
    setResults(proposals);
    setSelected(new Set(queued));
    setProgress(queued.length ? {...idle,batch:true,phase:'paused',total:queued.length} : idle);
  }

  function stop() {
    abort();
    if (progress.batch) setSelected(new Set());
    setProgress({...progress,phase:'stopped'});
  }

  function pick(ids:number[]) {
    if (running) return;
    setProgress(idle);
    setSelected(new Set(ids));
  }

  function removeSelection(id:number) {
    setSelected(previous=>{
      if (!previous.has(id)) return previous;
      const next=new Set(previous);
      next.delete(id);
      return next;
    });
  }

  function dismiss(id:number) {
    setResults(previous=>without(previous,id));
  }

  async function start(language:Language, terms:string[], single?:Block) {
    const jobs = single ? [single] : pending;
    if (!jobs.length || live.current) return;
    const controller = new AbortController();
    live.current = controller;
    const {signal} = controller;
    const continued = !single && (progress.phase==='paused' || progress.phase==='failed');
    const done = continued ? progress.done : 0;
    const state:Progress = {phase:'running',batch:!single,done,total:done+jobs.length};
    setProgress({...state});
    try {
      for (const block of jobs) {
        if (signal.aborted) return;
        const {id,text} = block;
        if (!single && latestEdits.current.has(id)) {
          removeSelection(id);
          state.done++;
          continue;
        }
        setProgress({...state,current:id});
        const report = await request<RewriteReport>('/api/rewrite',{
          text,language,candidates:2,protected_terms:terms,
        },signal);
        // Imports, mode changes and cancellation supersede any late reply.
        if (signal.aborted) return;
        if (!validReport(report,text)) throw new Error('invalid_response');
        const safe = report.status === 'completed' && !badText(report.output)
          && report.output !== text && report.segments.every(s=>!s.audit.blocked);
        const result:Proposal = safe ? {report,text:report.output} : {report,retained:retainedReason(report)};
        setResults(previous=>new Map(previous).set(id,result));
        if (report.status==='failed') throw new Error('generation_failed');
        removeSelection(id);
        state.done++;
      }
      setProgress({...state,phase:'complete'});
    } catch {
      if (!signal.aborted) setProgress(p=>({...p,phase:'failed'}));
    } finally {
      if (live.current === controller) live.current = null;
    }
  }

  return {results,ready,retained,pending,available,selected,progress,running,start,pause,stop,reset,pick,
    removeSelection,dismiss};
}
