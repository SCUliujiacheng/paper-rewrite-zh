import { useEffect, useMemo, useRef, useState } from 'react';
import { download, readText, request, wordBytes, wordFile } from '../api';
import { validText } from '../drafts';
import { validAudit, validReport, type Workbench } from '../useWorkbench';
import type { Audit, Language, RewriteReport } from '../types';
import { ContentChecks, Issues } from './ContentChecks';

interface Block { id: number; text: string; reason: string }
interface Index { sha256: string; blocks: Block[] }
interface Original extends Index { content: string; name: string }
interface Edit { id: number; text: string }
interface ExportResult { content: string; findings: {id: number; audit: Audit}[] }
const schema = 'paper-rewrite/paragraphs-v1';
const wordMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function badText(text: string) {
  return !validText(text) || !text.trim() || Array.from(text).length > 12000
    || /[\u0001-\u001f\u0085\u2028\u2029\ufffe\uffff]/u.test(text);
}

function readEdits(file: Original, raw: string) {
  const data = JSON.parse(raw);
  const next = new Map<number, string>();
  const editable = new Set(file.blocks.filter(b => !b.reason).map(b => b.id));
  if (data?.format !== schema || data.sha256 !== file.sha256 || !Array.isArray(data.edits)
    || !data.edits.length || data.edits.length > editable.size) throw new Error('draft');
  for (const edit of data.edits) {
    if (!edit || !editable.has(edit.id) || next.has(edit.id) || badText(edit.text)) throw new Error('draft');
    next.set(edit.id, edit.text);
  }
  if (!validText(data.terms) || (data.language !== 'en' && data.language !== 'zh')) throw new Error('draft');
  return {edits:next,terms:data.terms,language:data.language as Language};
}

export function WordCopy({ active, work }: {active:boolean; work:Workbench}) {
  const {t, locale} = work;
  const source = useRef<HTMLInputElement>(null);
  const draft = useRef<HTMLInputElement>(null);
  const live = useRef<AbortController | null>(null);
  const [file, setFile] = useState<Original | null>(null);
  const [index, setIndex] = useState(0);
  const [language, setLanguage] = useState<Language>(work.language);
  const [terms, setTerms] = useState('');
  const [edits, setEdits] = useState(new Map<number,string>());
  const [pending, setPending] = useState<ExportResult | null>(null);
  const [suggestion, setSuggestion] = useState<RewriteReport | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const blocks = file?.blocks;
  const selected = blocks?.[index];
  const value = selected && (edits.get(selected.id) ?? selected.text);
  const available = useMemo(() => blocks?.filter(b => !b.reason).length ?? 0,[blocks]);
  const changed = useMemo<Edit[]>(() => Array.from(edits, ([id,text]) => ({id,text})),[edits]);
  const invalidEdit = changed.find(edit => badText(edit.text));
  const invalid = !!invalidEdit;
  const protectedTerms = terms.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const badTerms = protectedTerms.length > 30 || protectedTerms.some(s => Array.from(s).length > 100);
  const reasons: Record<string,string> = {
    table:t.wordTable, image:t.wordImage, field:t.wordField,
    references:t.wordReferences, format:t.wordFormat,
  };

  useEffect(() => {
    if (!edits.size) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  },[edits.size]);
  useEffect(() => {
    if (!active) { live.current?.abort(); setBusy(false); }
    return () => live.current?.abort();
  },[active]);

  function cancel() { live.current?.abort(); setBusy(false); }
  function reset() { cancel(); setError(''); setSuggestion(null); setPending(null); }
  function choose(next:number) {
    cancel(); setIndex(next); setError(''); setSuggestion(null);
  }
  function update(text:string) {
    if (!selected || selected.reason) return;
    reset();
    const next = new Map(edits);
    if (text === selected.text) next.delete(selected.id);
    else next.set(selected.id,text);
    setEdits(next);
  }
  function discard() { return !edits.size || window.confirm(t.wordDiscard); }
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
      reset(); setFile(result); setEdits(new Map()); setTerms('');
      setIndex(Math.max(0,result.blocks.findIndex(b => !b.reason)));
    }, t.wordInvalidCopy);
  }
  function loadEdits(input?:File) {
    if (!file || !input) return;
    if (input.size > 4 * 1024 * 1024) { setError(t.wordRestoreError); return; }
    void run(async () => readEdits(file,await readText(input)), next => {
      if (!discard()) return;
      reset(); setEdits(next.edits); setTerms(next.terms); setLanguage(next.language);
      setIndex(file.blocks.findIndex(b => next.edits.has(b.id)));
    }, t.wordRestoreError);
  }
  function saveEdits() {
    if (!file) return;
    try {
      const data = JSON.stringify({format:schema,sha256:file.sha256,edits:changed,terms,language});
      if (new TextEncoder().encode(data).length > 4 * 1024 * 1024) throw new Error('too_large');
      download(data,'word-edits.json','application/json;charset=utf-8');
    } catch { setError(t.wordExportError); }
  }
  function saveWord(data:ExportResult) {
    if (!file) return;
    try {
      download(wordFile(data.content),file.name.replace(/\.docx$/i,'-revised.docx'),wordMime);
      setPending(null);
    } catch { setError(t.wordExportError); }
  }
  function prepare() {
    if (!file || !edits.size || invalid || badTerms) return;
    void run(signal => request<ExportResult>('/api/docx/revise',{
      content:file.content,sha256:file.sha256,edits:changed,protected_terms:protectedTerms,
    },signal), data => {
      if (!Array.isArray(data.findings) || !data.findings.every(f => edits.has(f.id) && validAudit(f.audit))) {
        throw new Error('invalid_findings');
      }
      if (data.findings.length) setPending(data);
      else saveWord(data);
    },t.wordExportError);
  }
  function suggest() {
    if (!selected || selected.reason || badTerms) return;
    setSuggestion(null);
    void run(signal => request<RewriteReport>('/api/rewrite',{
      text:selected.text,language,candidates:2,protected_terms:protectedTerms,
    },signal), result => {
      if (!validReport(result,selected.text)) throw new Error('invalid_response');
      setSuggestion(result);
    }, t.requestFailed);
  }
  if (!active) return null;
  const canUse = suggestion && suggestion.status === 'completed' && !badText(suggestion.output)
    && suggestion.output !== selected?.text;
  return <section className="word-workspace" aria-label={t.wordMode}>
    <div className="word-actions">
      <button className={file ? '' : 'primary'} onClick={()=>source.current?.click()} disabled={busy}>{t.wordOpen}</button>
      <input hidden type="file" ref={source} aria-label={t.wordFileLabel} accept=".docx"
        onChange={e=>{open(e.target.files?.[0]);e.target.value='';}}/>
      {file && <>
        <button onClick={saveEdits} disabled={busy || !edits.size || invalid}>{t.wordSave}</button>
        <button onClick={()=>draft.current?.click()} disabled={busy}>{t.wordLoad}</button>
        <input hidden type="file" ref={draft} aria-label={t.wordDraftFile} accept=".json"
          onChange={e=>{loadEdits(e.target.files?.[0]);e.target.value='';}}/>
        <button onClick={()=>{if(discard()){reset();setFile(null);setEdits(new Map());setTerms('');}}}>{t.wordClose}</button>
      </>}
    </div>
    <p className="word-note">{t.wordGuide}</p>
    <p className="word-note">{t.wordPrivacy} {file && t.wordDraftHint}</p>
    {busy && <div className="word-actions"><span role="status">{t.wordWorking}</span><button onClick={cancel}>{t.cancel}</button></div>}
    {(error || invalid || badTerms) && <p role="alert" className="error-banner">
      {error || (invalid ? t.wordInvalidEdit : t.termsLimit)}
      {invalidEdit && blocks && <button onClick={()=>choose(blocks.findIndex(b=>b.id===invalidEdit.id))}>
        {t.paragraph} {invalidEdit.id}
      </button>}
    </p>}
    {file && blocks && selected && <>
      <div className="word-toolbar">
        <div className="report-summary"><strong>{file.name}</strong>
          <span>{t.editable} {available} · {t.locked} {blocks.length-available} · {t.edited} {edits.size}</span>
        </div>
        <div className="word-nav">
          <button disabled={!index} onClick={()=>choose(index-1)}>{t.wordPrevious}</button>
          <select aria-label={t.wordSwitch} value={selected.id} onChange={e=>choose(e.target.selectedIndex)}>
            {blocks.map(b=><option key={b.id} value={b.id}>
              #{b.id} {b.reason ? t.locked+' · '+reasons[b.reason] : edits.has(b.id) ? t.edited : t.editable}　{b.text.slice(0,64)}
            </option>)}
          </select>
          <button disabled={index===blocks.length-1} onClick={()=>choose(index+1)}>{t.wordNext}</button>
        </div>
        {!available && <p className="word-note">{t.wordNoEdit}</p>}
      </div>
      {selected.reason ? <div className="word-locked">
        <strong>{t.locked} · {reasons[selected.reason]}</strong><p>{selected.text}</p>
        <p className="word-note">{t.wordPreview}</p>
      </div> : <div className="editors">
        <div className="editor-column">
          <label className="editor-label" htmlFor="word-source">{t.source} · {t.paragraph} {selected.id}</label>
          <textarea className="draft-editor" id="word-source" readOnly value={selected.text} />
          <div className="word-actions">
            <select aria-label={t.textLanguage} value={language} onChange={e=>{reset();setLanguage(e.target.value as Language);}}>
              <option value="zh">中文</option><option value="en">English</option>
            </select>
            <button onClick={suggest} disabled={busy || !work.health?.model_ready || badTerms || Array.from(selected.text).length>1000}>{t.wordGenerate}</button>
          </div>
          <p className="word-note">{t.wordPrompt}</p>
        </div>
        <div className="editor-column output-column">
          <label className="editor-label" htmlFor="word-edit">{t.wordInput}</label>
          <textarea className="draft-editor" id="word-edit" value={value} spellCheck={false}
            onChange={e=>update(e.target.value)} />
          <div className="word-actions">
            <button disabled={!edits.has(selected.id)} onClick={()=>{if(window.confirm(t.wordConfirmChange))update(selected.text);}}>{t.wordRestore}</button>
          </div>
        </div>
      </div>}
      {suggestion && <section className="review-panel">
        <h2>{t.wordSuggested}</h2>
        {canUse ? <>
          <p className="word-suggestion">{suggestion.output}</p>
          <button onClick={()=>{if(!edits.has(selected.id)||window.confirm(t.wordConfirmChange))update(suggestion.output);}}>{t.wordAccept}</button>
        </> : <p>{t.wordNoSuggestion}</p>}
        <ContentChecks report={suggestion} t={t} locale={locale}/>
      </section>}
      <div className="word-bottom">
        <div>
          <label className="terms-label" htmlFor="word-terms">{t.protectedTerms}</label>
          <textarea className="terms-editor" id="word-terms" value={terms} onChange={e=>{reset();setTerms(e.target.value);}}/>
        </div>
        <button className="primary" disabled={!edits.size || busy || invalid || badTerms}
          onClick={prepare}>{t.wordExport}</button>
      </div>
      {pending && <section className="review-panel">
        <h2>{t.reviewTitle}</h2>
        <p role="status">{t.wordPending}</p>
        {pending.findings.map(f=><article className="segment" key={f.id}>
          <button onClick={()=>choose(blocks.findIndex(b=>b.id===f.id))}>{t.paragraph} {f.id}</button>
          <Issues audit={f.audit} locale={locale} t={t}/>
        </article>)}
        <button onClick={()=>saveWord(pending)}>{t.wordFinish}</button>
      </section>}
      <p className="word-note">{t.reviewNotice}</p>
    </>}
  </section>;
}
