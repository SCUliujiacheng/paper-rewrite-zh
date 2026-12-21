import { useEffect, useMemo, useRef, useState } from 'react';
import { download, readText, request, wordBytes, wordFile } from '../api';
import { validText } from '../drafts';
import { validAudit, type Workbench } from '../useWorkbench';
import { badText, canSuggest, useWordQueue, type Block } from '../useWordQueue';
import { MAX_WORD_DRAFT, readEdits, serializeWord, type Edit, type WordDraft } from '../wordDraft';
import { ClearWordRecovery, WordRecovery } from './WordRecovery';
import type { Audit, Language } from '../types';
import { ContentChecks, Issues } from './ContentChecks';
import { Diff } from './Diff';
import { WordBatch } from './WordBatch';
import { WordNavigator } from './WordNavigator';

interface Index { sha256: string; blocks: Block[] }
interface Original extends Index { content: string; name: string; session:number }
interface ExportResult { content: string; findings: {id: number; audit: Audit}[] }
const wordMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function WordCopy({ active, work }: {active:boolean; work:Workbench}) {
  const {t, locale} = work;
  const source = useRef<HTMLInputElement>(null);
  const nextSession = useRef(0);
  const draft = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const live = useRef<AbortController | null>(null);
  const [file, setFile] = useState<Original | null>(null);
  const [index, setIndex] = useState(0);
  const [language, setLanguage] = useState<Language>(work.language);
  const [terms, setTerms] = useState('');
  const [edits, setEdits] = useState(new Map<number,string>());
  const [pending, setPending] = useState<ExportResult | null>(null);
  // An entry with a null value was checked and had no findings. A missing entry needs checking.
  const [checks,setChecks] = useState(new Map<number,Audit|null>());
  const [rejected,setRejected] = useState(new Map<number,Audit>());
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const blocks = file?.blocks;
  const selected = blocks?.[index];
  const blocked = selected && rejected.get(selected.id);
  const finding = selected && checks.get(selected.id);
  const queue = useWordQueue(active,blocks,edits);
  const suggestion = selected && queue.results.get(selected.id);
  const hasWork = edits.size>0 || queue.results.size>0 || queue.pending.length>0 || !!terms;
  const value = selected && (edits.get(selected.id) ?? selected.text);
  const available = useMemo(() => blocks?.filter(b => !b.reason).length ?? 0,[blocks]);
  const changed = useMemo<Edit[]>(() => Array.from(edits, ([id,text]) => ({id,text})),[edits]);
  const snapshot = useMemo(()=>file && selected ? {
    sha256:file.sha256, selected:selected.id, edits:changed, terms, language,
    proposals:queue.ready.map(({id})=>({id,text:queue.results.get(id)!.text!})),
    retained:queue.retained.map(({id})=>({id,reason:queue.results.get(id)!.retained!})),
    queued:queue.pending.map(b=>b.id),
  } : null,[file,selected,changed,terms,language,queue.ready,queue.retained,queue.results,queue.pending]);
  const invalidEdit = changed.find(edit => badText(edit.text));
  const invalid = !!invalidEdit;
  const protectedTerms = terms.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const badTerms = protectedTerms.length > 30 || protectedTerms.some(s => Array.from(s).length > 100);
  const reasons: Record<string,string> = {
    table:t.wordTable, image:t.wordImage, field:t.wordField,
    references:t.wordReferences, format:t.wordFormat,
  };

  useEffect(() => {
    if (!hasWork) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  },[hasWork]);
  useEffect(() => {
    if (!active) { live.current?.abort(); setBusy(false); }
    return () => live.current?.abort();
  },[active]);

  function cancel() { live.current?.abort(); setBusy(false); }
  function reset() { cancel(); setError(''); setPending(null); }
  function resetChecks() { reset(); setChecks(new Map()); setRejected(new Map()); }
  function choose(next:number) {
    cancel(); setIndex(next); setError('');
  }
  function dismiss(id:number) {
    setRejected(current=>{
      if (!current.has(id)) return current;
      const next=new Map(current); next.delete(id); return next;
    });
    queue.dismiss(id);
  }
  function update(text:string) {
    if (!selected || selected.reason) return;
    reset();
    if (checks.has(selected.id)) {
      const current=new Map(checks);
      current.delete(selected.id);
      setChecks(current);
    }
    const next = new Map(edits);
    if (text === selected.text) next.delete(selected.id);
    else { next.set(selected.id,text); queue.removeSelection(selected.id); }
    setEdits(next);
  }
  function discard() { return !hasWork || window.confirm(t.wordDiscard); }
  async function run<T>(
    task:(signal:AbortSignal)=>Promise<T>, accept:(result:T)=>void, failure:string,
  ) {
    live.current?.abort();
    const controller = new AbortController();
    live.current = controller;
    setBusy(true); setError('');
    try {
      const result = await task(controller.signal);
      if (!controller.signal.aborted) accept(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error && error.message === 'word_protected' ? t.wordProtected : failure);
      }
    } finally { if (live.current === controller) setBusy(false); }
  }
  function open(input?: File) {
    if (!input) return;
    if (!/\.docx$/i.test(input.name) || input.size > 12*1024*1024) { setError(t.wordInvalidCopy); return; }
    if (!window.confirm(t.wordConsent)) return;
    void run(async signal => {
      const content = await wordBytes(input,signal);
      const info = await request<Index>('/api/docx/inspect',{content},signal);
      if (!/^[0-9a-f]{64}$/.test(info.sha256) || !Array.isArray(info.blocks) || !info.blocks.length
        || !info.blocks.every(b => Number.isInteger(b.id) && validText(b.text) && typeof b.reason === 'string')) {
        throw new Error('invalid_document');
      }
      return {name:input.name,content,blocks:info.blocks,sha256:info.sha256};
    }, result => {
      if (!discard()) return;
      resetChecks(); queue.reset(); setFile({...result,session:++nextSession.current}); setEdits(new Map()); setTerms('');
      setIndex(Math.max(0,result.blocks.findIndex(b => !b.reason)));
    }, t.wordInvalidCopy);
  }
  function restore(next:WordDraft) {
    if (!file || !discard()) return false;
    resetChecks(); queue.reset(next.queued,next.proposals);
    setEdits(next.edits); setTerms(next.terms); setLanguage(next.language);
    setIndex(file.blocks.findIndex(b => next.selected!==undefined ? b.id===next.selected :
      next.edits.has(b.id) || next.proposals.has(b.id) || b.id===next.queued[0]));
    return true;
  }
  function loadEdits(input?:File) {
    if (!file || !input) return;
    if (input.size > MAX_WORD_DRAFT) { setError(t.wordRestoreError); return; }
    void run(async () => readEdits(file,await readText(input)),restore,t.wordRestoreError);
  }
  function saveEdits() {
    if (!snapshot) return;
    try {
      download(serializeWord(snapshot),'word-edits.json','application/json;charset=utf-8');
    } catch { setError(t.wordDraftTooLarge); }
  }
  function saveWord(data:ExportResult) {
    if (!file) return;
    try {
      download(wordFile(data.content),file.name.replace(/\.docx$/i,'-revised.docx'),wordMime);
      setPending(null);
    } catch { setError(t.wordExportError); }
  }
  function prepare(checkOnly=false) {
    if (!file || !edits.size || invalid || badTerms) return;
    setPending(null);
    void run(signal => request<ExportResult>('/api/docx/revise',{
      content:file.content,sha256:file.sha256,edits:changed,protected_terms:protectedTerms,
    },signal), data => {
      if (!Array.isArray(data.findings) || !data.findings.every(f => edits.has(f.id) && validAudit(f.audit))
        || new Set(data.findings.map(f=>f.id)).size!==data.findings.length) {
        throw new Error('invalid_findings');
      }
      const current=new Map<number,Audit|null>(changed.map(edit=>[edit.id,null]));
      for (const f of data.findings) current.set(f.id,f.audit);
      setChecks(current);
      if (checkOnly) return;
      if (data.findings.length) setPending(data);
      else saveWord(data);
    },checkOnly?t.wordCheckFailed:t.wordExportError);
  }
  function suggest(single?:Block) {
    if (busy || badTerms || !work.health?.model_ready || (single && !canSuggest(single))) return;
    setError('');
    void queue.start(language,protectedTerms,single);
  }
  function reviewNext(list:'ready'|'retained',advance=false) {
    if (!blocks || !selected || !queue[list].length) return;
    const next=queue[list].find(b=>b.id>selected.id || (!advance && b.id===selected.id)) ?? queue[list][0];
    choose(blocks.indexOf(next));
    window.requestAnimationFrame(()=>{
      reviewHeading.current?.focus({preventScroll:true});
      reviewHeading.current?.scrollIntoView?.({block:'start'});
    });
  }
  function accept(advance:boolean) {
    const candidate=suggestion?.text;
    if (!selected || !candidate || busy || badTerms) return;
    if (edits.has(selected.id) && !window.confirm(t.wordConfirmChange)) return;
    void run(signal=>request<Audit>('/api/check',{
      source:selected.text,candidate,protected_terms:protectedTerms,
    },signal),audit=>{
      if (!validAudit(audit)) throw new Error('invalid_response');
      if (audit.blocked || audit.issues.length) {
        setRejected(previous=>new Map(previous).set(selected.id,audit));
        return;
      }
      update(candidate);
      dismiss(selected.id);
      if (advance) reviewNext('ready',true);
    },t.requestFailed);
  }
  if (!active && !file) return null;
  const processing = busy || queue.running;
  return <section className="word-workspace" aria-label={t.wordMode} hidden={!active}>
    <div className="word-actions">
      <button className={file ? '' : 'primary'} onClick={()=>source.current?.click()} disabled={processing}>{t.wordOpen}</button>
      <input hidden type="file" ref={source} aria-label={t.wordFileLabel} accept=".docx"
        onChange={e=>{open(e.target.files?.[0]);e.target.value='';}}/>
      {file && <>
        <button onClick={saveEdits} disabled={busy || !hasWork}>{t.wordSave}</button>
        <button onClick={()=>draft.current?.click()} disabled={processing}>{t.wordLoad}</button>
        <input hidden type="file" ref={draft} aria-label={t.wordDraftFile} accept=".json"
          onChange={e=>{loadEdits(e.target.files?.[0]);e.target.value='';}}/>
        <button onClick={()=>{if(discard()){resetChecks();queue.reset();setFile(null);setEdits(new Map());setTerms('');}}}>{t.wordClose}</button>
      </>}
    </div>
    <p className="word-note">{t.wordGuide}</p>
    <p className="word-note">{t.wordPrivacy} {file && t.wordDraftHint}</p>
    {file && snapshot ? <WordRecovery key={file.session} t={t} blocks={file.blocks}
      snapshot={snapshot} busy={processing} active={active} onRestore={restore}/> : <ClearWordRecovery t={t}/>}
    {busy && <div className="word-actions"><span role="status">{t.wordWorking}</span><button onClick={cancel}>{t.cancel}</button></div>}
    {(error || invalid || badTerms) && <p role="alert" className="error-banner">
      {error || (invalid ? t.wordInvalidEdit : t.termsLimit)}
      {invalidEdit && blocks && <button onClick={()=>choose(blocks.findIndex(b=>b.id===invalidEdit.id))}>
        {t.paragraph} {invalidEdit.id}
      </button>}
    </p>}
    {active && file && blocks && selected && <>
      <div className="word-toolbar">
        <div className="report-summary"><strong>{file.name}</strong>
          <span>{t.editable} {available} · {t.locked} {blocks.length-available} · {t.edited} {edits.size}</span>
        </div>
        <WordNavigator key={file.session} t={t} blocks={blocks} index={index} queue={queue} edits={edits}
          checks={checks} rejected={rejected} checkAll={()=>prepare(true)} disabled={busy || invalid || badTerms}
          choose={choose}/>
        <div className="word-nav">
          <button disabled={!index} onClick={()=>choose(index-1)}>{t.wordPrevious}</button>
          <select aria-label={t.wordSwitch} value={selected.id} onChange={e=>choose(e.target.selectedIndex)}>
            {blocks.map(b=><option key={b.id} value={b.id}>
              #{b.id} {b.reason ? t.locked+' · '+reasons[b.reason] : edits.has(b.id) ? t.edited : t.editable}
              {queue.results.get(b.id)?.text ? ' · '+t.wordReview : queue.results.has(b.id) ? ' · '+t.retained : ''}　{b.text.slice(0,64)}
            </option>)}
          </select>
          <button disabled={index===blocks.length-1} onClick={()=>choose(index+1)}>{t.wordNext}</button>
        </div>
        {!available && <p className="word-note">{t.wordNoEdit}</p>}
        {available>0 && <WordBatch key={file.sha256} t={t} queue={queue}
          disabled={busy || !work.health?.model_ready || badTerms} start={()=>suggest()} review={reviewNext}/>}
      </div>
      {selected.reason ? <div className="word-locked" id="word-locked" tabIndex={-1}>
        <strong>{t.locked} · {reasons[selected.reason]}</strong><p>{selected.text}</p>
        <p className="word-note">{t.wordPreview}</p>
      </div> : <div className="editors">
        <div className="editor-column">
          <label className="editor-label" htmlFor="word-source">{t.source} · {t.paragraph} {selected.id}</label>
          <textarea className="draft-editor" id="word-source" readOnly value={selected.text} />
          <div className="word-actions">
            <select aria-label={t.textLanguage} value={language} disabled={queue.running} onChange={e=>{reset();setLanguage(e.target.value as Language);}}>
              <option value="zh">中文</option><option value="en">English</option>
            </select>
            <button onClick={()=>suggest(selected)} disabled={processing || !!suggestion?.text || !work.health?.model_ready || badTerms || !canSuggest(selected)}>{t.wordGenerate}</button>
          </div>
          <p className="word-note">{t.wordPrompt}</p>
        </div>
        <div className="editor-column output-column">
          <label className="editor-label" htmlFor="word-edit">{t.wordInput}</label>
          <textarea className="draft-editor" id="word-edit" value={value} spellCheck={false}
            onChange={e=>update(e.target.value)} />
          {finding && !pending && <div className="word-finding">
            <strong>{t.wordFlagged} · {t.paragraph} {selected.id}</strong>
            <Issues audit={finding} t={t} locale={locale}/>
          </div>}
          <div className="word-actions">
            <button disabled={!edits.has(selected.id)} onClick={()=>{if(window.confirm(t.wordConfirmChange))update(selected.text);}}>{t.wordRestore}</button>
          </div>
        </div>
      </div>}
      {suggestion && <section className="review-panel word-review">
        <h2 id="word-proposal" ref={reviewHeading} tabIndex={-1}>{t.wordSuggested} · {t.paragraph} {selected.id}</h2>
        {suggestion.text ? <>
          <div className="word-pair">
            <div><strong>{t.source}</strong><p>{selected.text}</p></div>
            <div><strong>{t.wordSuggested}</strong><p>{suggestion.text}</p></div>
          </div>
          {!suggestion.report && <details><summary>{t.outputDiff}</summary>
            <Diff original={selected.text} output={suggestion.text} label={t.outputDiff}/>
          </details>}
          {blocked && <><strong role="alert">{t.wordBlocked}</strong><Issues audit={blocked} t={t} locale={locale}/></>}
          <div className="word-actions">
            <button disabled={busy || badTerms || !!blocked} onClick={()=>accept(false)}>{t.wordAccept}</button>
            {queue.ready.length>1 && <button disabled={busy || badTerms || !!blocked} onClick={()=>accept(true)}>{t.wordAcceptNext}</button>}
            {queue.ready.length>1 && <button disabled={busy} onClick={()=>reviewNext('ready',true)}>{t.wordSkip}</button>}
            <button disabled={busy} onClick={()=>dismiss(selected.id)}>{t.wordDismiss}</button>
          </div>
        </> : <>
          {suggestion.report ? <p>{t.wordNoSuggestion}</p> : <p className={'word-restored '+
            (suggestion.retained==='unchanged' ? 'word-note' : 'word-finding')}>
            <strong>{suggestion.retained==='failed' ? t.wordRestoredFailed :
              suggestion.retained==='flagged' ? t.wordRestoredFlagged : t.wordRestoredHeld}</strong>
            {' '}{t.wordRestoredHint}
          </p>}
          <div className="word-actions">
            <button title={t.wordRetainedHint} disabled={processing} onClick={()=>dismiss(selected.id)}>{t.wordRetainedDone}</button>
            {queue.retained.length>1 && <button onClick={()=>reviewNext('retained',true)}>{t.wordNextRetained}</button>}
          </div>
        </>}
        {suggestion.report && <ContentChecks report={suggestion.report} t={t} locale={locale}/>}
      </section>}
      <div className="word-bottom">
        <button onClick={()=>document.getElementById('word-find')?.focus()}>{t.wordBack}</button>
        <div>
          <label className="terms-label" htmlFor="word-terms">{t.protectedTerms}</label>
          <textarea className="terms-editor" id="word-terms" value={terms} disabled={queue.running} onChange={e=>{resetChecks();setTerms(e.target.value);}}/>
        </div>
        <button className="primary" disabled={!edits.size || busy || invalid || badTerms}
          onClick={()=>prepare()}>{t.wordExport}</button>
      </div>
      {pending && <section className="review-panel">
        <h2>{t.reviewTitle}</h2>
        <p role="status">{t.wordPending}</p>
        {pending.findings.map(f=><article className="segment" key={f.id}>
          <button onClick={()=>{
            choose(blocks.findIndex(b=>b.id===f.id));
            window.requestAnimationFrame(()=>document.getElementById('word-edit')?.focus());
          }}>{t.paragraph} {f.id}</button>
          <Issues audit={f.audit} locale={locale} t={t}/>
        </article>)}
        <button onClick={()=>saveWord(pending)}>{t.wordFinish}</button>
      </section>}
      <p className="word-note">{t.reviewNotice}</p>
    </>}
  </section>;
}
