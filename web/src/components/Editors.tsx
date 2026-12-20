import { download } from '../api';
import type { Workbench } from '../useWorkbench';

export function Editors({ work, onReview }: { work: Workbench; onReview: () => void }) {
  const { t, report } = work;
  function exportReport() { if (report) download(JSON.stringify({ ...report, ...(work.manualRevision ? { manual_revision: work.manualRevision } : {}), detector_report: work.detectorReport, detector_report_origin: work.detectorReport ? work.imported ? 'user_supplied' : 'external_api' : 'not_run' }, null, 2), 'rewrite-report.json', 'application/json;charset=utf-8'); }
  return <>
    <div className="editors">
      <div className="editor-column">
        <label className="editor-label" htmlFor="source">{t.source}</label>
        <textarea id="source" className="draft-editor" value={work.source} placeholder={t.sourcePlaceholder} onChange={event => work.changeSource(event.target.value)} spellCheck={false} aria-describedby="limits" />
        <div className="source-meta"><span>{Array.from(work.source).length} / 12000 {t.chars}</span></div>
        <label className="terms-label" htmlFor="terms">{t.protectedTerms}</label>
        <textarea id="terms" className="terms-editor" value={work.terms} placeholder="BM25" onChange={event => work.changeTerms(event.target.value)} spellCheck={false} />
      </div>
      {work.comparing ? <RevisionEditor work={work} /> : <div className="editor-column output-column">
        <label className="editor-label" htmlFor="output">{t.output}</label>
        <textarea id="output" className="draft-editor" value={work.output} placeholder={t.outputPlaceholder} readOnly={!report && !work.manualRevision} onChange={event => work.changeOutput(event.target.value)} spellCheck={false} />
        {(report || work.manualRevision) && <>
          <div className="manual-controls">
            <span>{!report ? t.detached : work.manualRevision ? t.editedByUser : t.downloadReview}</span>
            {work.busy === 'check'
              ? <><span role="status">{t.checkingDraft}</span><button onClick={work.cancel}>{t.cancel}</button></>
              : <button disabled={!work.manualRevision || !work.source.trim() || !work.output.trim() || work.tooLong || !!work.busy}
                onClick={() => { onReview(); void work.recheckDraft(); }}>{t.recheckDraft}</button>}
          </div>
          <div className="export-row"><span>{t.downloadReview}</span><div>
            <button disabled={!work.output.trim()} onClick={() => download(work.output, 'rewrite.txt', 'text/plain;charset=utf-8')}>{t.exportTxt}</button>
            <button disabled={!work.output.trim() || !!work.busy} onClick={work.exportWord}>{t.exportWord}</button>
            {report && <button onClick={exportReport}>{t.exportJson}</button>}
            {!report && work.manualRevision?.audit && <button onClick={() => exportComparison(work, work.output)}>{t.exportJson}</button>}
          </div></div>
        </>}
      </div>}
    </div>
    {work.comparing ? <CompareActions work={work} /> : <div className="action-row">
      {work.busy === 'rewrite' ? <><span role="status" className="working">{t.running}</span><button onClick={work.cancel}>{t.cancel}</button></> : <button className="primary" disabled={!work.source.trim() || work.tooLong || !!work.busy || !work.health?.model_ready} onClick={() => void work.rewrite()}>{t.rewrite}</button>}
      <span>{t.localOnly}</span>
    </div>}
  </>;
}

function exportComparison(work: Workbench, candidate: string) {
  const audit = work.comparing ? work.comparison : work.manualRevision?.audit;
  if (!audit) return;
  const data = { mode: 'comparison', source: work.source, candidate, protected_terms: work.protectedTerms, audit };
  download(JSON.stringify(data, null, 2), 'comparison.json', 'application/json;charset=utf-8');
}

function RevisionEditor({ work }: { work: Workbench }) {
  const { t, revisionDraft, comparison } = work;
  return <div className="editor-column output-column">
    <label className="editor-label" htmlFor="revision">{t.revision}</label>
    <textarea id="revision" className="draft-editor" value={revisionDraft} spellCheck={false}
      placeholder={t.comparePlaceholder} aria-describedby="limits"
      onChange={event => work.changeRevision(event.target.value)} />
    <div className="source-meta"><span>{Array.from(revisionDraft).length} / 12000 {t.chars}</span></div>
    <div className="export-row">
      <span>{comparison && t.exportNotice}</span>
      <div>
        <button disabled={!revisionDraft.trim()} onClick={() => download(revisionDraft, 'revision.txt', 'text/plain;charset=utf-8')}>{t.exportTxt}</button>
        <button disabled={!revisionDraft.trim() || !!work.busy} onClick={work.exportWord}>{t.exportWord}</button>
        {comparison && <button onClick={() => exportComparison(work, revisionDraft)}>{t.exportJson}</button>}
      </div>
    </div>
  </div>;
}

function CompareActions({ work }: { work: Workbench }) {
  const { t, busy, tooLong } = work;
  return <div className="action-row">
    {busy === 'check' ? <>
      <span role="status">{t.checkingDraft}</span><button onClick={work.cancel}>{t.cancel}</button>
    </> : <button className="primary" disabled={!work.source.trim() || !work.revisionDraft.trim() || tooLong || !!busy}
      onClick={() => void work.recheckDraft()}>{t.runCheck}</button>}
    <span>{t.localCheck}</span>
  </div>;
}
