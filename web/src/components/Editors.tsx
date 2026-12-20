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
        <textarea id="output" className="draft-editor" value={work.output} placeholder={t.outputPlaceholder} readOnly={!report} onChange={event => work.changeOutput(event.target.value)} spellCheck={false} />
        {report && <>
          <div className="manual-controls"><span>{work.manualRevision ? t.editedByUser : t.downloadReview}</span>{work.busy === 'check' ? <><span role="status">{t.checkingDraft}</span><button onClick={work.cancel}>{t.cancel}</button></> : <button disabled={!work.manualRevision || !work.output.trim() || !!work.busy} onClick={() => { onReview(); void work.recheckDraft(); }}>{t.recheckDraft}</button>}</div>
          <div className="export-row"><span>{t.downloadReview}</span><div><button disabled={!work.output.trim()} onClick={() => download(work.output, 'rewrite.txt', 'text/plain;charset=utf-8')}>{t.exportTxt}</button><button onClick={exportReport}>{t.exportJson}</button></div></div>
        </>}
      </div>}
    </div>
    {work.comparing ? <CompareActions work={work} /> : <div className="action-row">
      {work.busy === 'rewrite' ? <><span role="status" className="working">{t.running}</span><button onClick={work.cancel}>{t.cancel}</button></> : <button className="primary" disabled={!work.source.trim() || work.tooLong || !!work.busy || !work.health?.model_ready} onClick={() => void work.rewrite()}>{t.rewrite}</button>}
      <span>{t.localOnly}</span>
    </div>}
  </>;
}

function RevisionEditor({ work }: { work: Workbench }) {
  const { t, revisionDraft, comparison } = work;
  function exportComparison() {
    if (!comparison) return;
    const data = {
      mode: 'comparison', source: work.source, candidate: revisionDraft,
      protected_terms: work.protectedTerms, audit: comparison,
    };
    download(JSON.stringify(data, null, 2), 'comparison.json', 'application/json;charset=utf-8');
  }
  return <div className="editor-column output-column">
    <label className="editor-label" htmlFor="revision">{t.revision}</label>
    <textarea id="revision" className="draft-editor" value={revisionDraft} spellCheck={false}
      placeholder={t.comparePlaceholder} aria-describedby="limits"
      onChange={event => work.changeRevision(event.target.value)} />
    <div className="source-meta"><span>{Array.from(revisionDraft).length} / 12000 {t.chars}</span></div>
    <div className="export-row">
      <span>{comparison && t.exportNotice}</span>
      <div>
        <button disabled={!revisionDraft.trim() || work.tooLong} onClick={() => download(revisionDraft, 'revision.txt', 'text/plain;charset=utf-8')}>{t.exportTxt}</button>
        {comparison && <button onClick={exportComparison}>{t.exportJson}</button>}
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
