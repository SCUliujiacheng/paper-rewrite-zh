import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createWord, download, readText, readWord, request } from './api';
import { FORMAT, MAX_DRAFT_BYTES, parseDraft, readSession, serializeDraft, useTabRecovery, validText, type Draft } from './drafts';
import { defaultLocale, examples, strings } from './i18n';
import type { Audit, DetectorReport, DocumentAudit, Health, Language, ManualRevision, RewriteReport } from './types';

export function isDocumentAudit(value: Audit): value is DocumentAudit {
  if (!('scope' in value) || !('changes' in value) || !Array.isArray(value.changes)) return false;
  return (value.scope === 'paragraphs' || value.scope === 'document')
    && value.changes.every(change => change && Number.isInteger(change.paragraph)
      && typeof change.original === 'string' && typeof change.output === 'string');
}

export function validAudit(value: Audit) {
  return !!value && typeof value.blocked === 'boolean' && value.requires_review === true
    && Array.isArray(value.issues) && value.issues.every(issue => issue
      && typeof issue.code === 'string' && typeof issue.severity === 'string');
}

function validDetector(report: DetectorReport) {
  return !!report && typeof report.detector === 'string' && typeof report.status === 'string'
    && (report.measured_at === null || typeof report.measured_at === 'string')
    && (report.error == null || typeof report.error === 'string')
    && (report.model_version == null || typeof report.model_version === 'string');
}

export function validReport(report: RewriteReport, original: string) {
  return !!report && report.source === original && validText(report.output) && !!report.output.trim()
    && Number.isFinite(report.elapsed_seconds) && typeof report.model === 'string'
    && report.requires_review === true && ['completed','partial','failed','unchanged'].includes(report.status)
    && Array.isArray(report.warnings) && report.warnings.every(warning => typeof warning === 'string')
    && Array.isArray(report.segments) && report.segments.every(segment => segment
      && (typeof segment.id === 'string' || Number.isInteger(segment.id))
      && ['rewritten','retained','skipped','failed'].includes(segment.status)
      && validText(segment.original) && validText(segment.output) && validAudit(segment.audit)
      && Array.isArray(segment.attempts) && segment.attempts.every(attempt => attempt
        && validText(attempt.text) && (attempt.error == null || typeof attempt.error === 'string')
        && (attempt.audit === null || validAudit(attempt.audit))));
}

export function useWorkbench() {
  const [restored] = useState(readSession);
  const [locale, setLocale] = useState<Language>(defaultLocale);
  const [language, setLanguage] = useState<Language>(restored?.language ?? defaultLocale);
  const [source, setSource] = useState(restored?.source ?? '');
  const [comparing, setComparing] = useState(restored?.comparing ?? false);
  const [revisionDraft, setRevisionDraft] = useState(restored?.revision ?? '');
  const [comparison, setComparison] = useState<DocumentAudit | null>(null);
  const [terms, setTerms] = useState(restored?.terms ?? '');
  const [candidates, setCandidates] = useState(restored?.candidates ?? 2);
  const [health, setHealth] = useState<Health | null>(null);
  const [connectionError, setConnectionError] = useState(false);
  const [report, setReport] = useState<RewriteReport | null>(null);
  const [manualOutput, setManualOutput] = useState<string | null>(restored?.output ?? null);
  const [manualAudit, setManualAudit] = useState<Audit | null>(null);
  const [detectorReport, setDetectorReport] = useState<DetectorReport | null>(null);
  const [imported, setImported] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<'rewrite' | 'detector' | 'import' | 'check' | 'word' | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const localeRef = useRef(locale); localeRef.current = locale;
  const t = strings[locale];
  const workingOutput = manualOutput ?? report?.output ?? null;
  const draft = useMemo<Draft>(() => ({
    format: FORMAT, source, revision: revisionDraft, output: workingOutput, terms, language, candidates, comparing,
  }), [source, revisionDraft, workingOutput, terms, language, candidates, comparing]);
  const recovery = useTabRecovery(draft, !!restored);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const healthRequest = useRef<AbortController | null>(null);
  const refreshHealth = useCallback(async () => {
    healthRequest.current?.abort();
    const controller = new AbortController();
    healthRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const result = await request<Health>('/api/health', undefined, controller.signal);
      if (healthRequest.current !== controller) return;
      if (typeof result?.model_ready !== 'boolean') throw new Error('invalid_health');
      setHealth(result); setConnectionError(false);
    } catch {
      if (healthRequest.current === controller) { setHealth(null); setConnectionError(true); }
    } finally { window.clearTimeout(timer); }
  }, []);
  useEffect(() => {
    function checkOnReturn() { if (!document.hidden) void refreshHealth(); }
    void refreshHealth();
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => {
      document.removeEventListener('visibilitychange', checkOnReturn);
      healthRequest.current?.abort(); healthRequest.current = null;
      active.current?.abort(); revision.current++;
    };
  }, [refreshHealth]);

  function cancel() { active.current?.abort(); active.current = null; revision.current++; setBusy(null); }
  function invalidate(keep: string | null = manualOutput) {
    cancel(); setComparison(null); setReport(null); setManualOutput(keep); setManualAudit(null);
    setDetectorReport(null); setImported(false); setConsent(false); setError('');
  }
  function switchMode(next: boolean) {
    if (next === comparing) return;
    cancel(); setConsent(false); setError(''); setComparing(next);
  }
  function changeRevision(value: string) {
    cancel(); setComparison(null); setRevisionDraft(value); setError('');
  }
  function clearDrafts() {
    if (recovery.hasDraft && !window.confirm(t.confirmClear)) return;
    invalidate(null); setSource(''); setRevisionDraft(''); setTerms('');
    if (recovery.enabled || recovery.failed) recovery.changeRecovery(false);
  }
  function replaceSource(value: string) {
    if ((source || workingOutput) && !window.confirm(t.confirmReplace)) return;
    invalidate(null); setSource(value);
  }
  function loadExample() { replaceSource(examples[language]); }
  function saveDraft() {
    try {
      const filename = 'draft-' + new Date().toISOString().replace(/[:.]/g, '-') + '.paper.json';
      download(serializeDraft(draft), filename, 'application/json;charset=utf-8');
      setError('');
    } catch { setError(t.saveFailed); }
  }
  async function openDraft(file?: File) {
    if (!file) return;
    cancel();
    const current = revision.current;
    if (file.size > MAX_DRAFT_BYTES) { setError(t.draftError); return; }
    try {
      const data = parseDraft(await readText(file));
      if (current !== revision.current || (recovery.hasDraft && !window.confirm(t.confirmOpen))) return;
      if (recovery.enabled || recovery.failed) recovery.changeRecovery(false);
      invalidate(data.output);
      setLanguage(data.language); setSource(data.source); setTerms(data.terms);
      setRevisionDraft(data.revision); setCandidates(data.candidates); setComparing(data.comparing);
    } catch { if (current === revision.current) setError(t.draftError); }
  }
  function changeSource(value: string) { invalidate(); setSource(value); }
  function changeTerms(value: string) { invalidate(workingOutput); setTerms(value); }
  function changeLanguage(value: Language) { invalidate(workingOutput); setLanguage(value); }
  function changeCandidates(value: number) { invalidate(workingOutput); setCandidates(value); }
  function changeOutput(value: string) {
    if (workingOutput === null) return;
    if (Array.from(value).length > 12000 && value.length >= workingOutput.length) { setError(t.manualOutputLimit); return; }
    cancel(); setManualOutput(value === report?.output ? null : value); setManualAudit(null);
    setDetectorReport(null); setImported(false); setConsent(false); setError('');
  }
  const output = workingOutput ?? '';
  const manualRevision: ManualRevision | null = manualOutput === null ? null : { output: manualOutput, audit: manualAudit, status: manualAudit ? 'checked' : 'needs_recheck' };
  const protectedTerms = terms.split(/\r?\n/).map(term => term.trim()).filter(Boolean);
  const invalidTerms = protectedTerms.length > 30 || protectedTerms.some(term => Array.from(term).length > 100);
  const tooLong = Array.from(source).length > 12000 || comparing && Array.from(revisionDraft).length > 12000;

  async function run<T>(kind: NonNullable<typeof busy>, action: (signal: AbortSignal) => Promise<T>, accept: (value: T) => void) {
    cancel(); const current = revision.current; const controller = new AbortController(); active.current = controller;
    setBusy(kind); setError('');
    try { const value = await action(controller.signal); if (current === revision.current && !controller.signal.aborted) accept(value); }
    catch (failure) {
      if (current !== revision.current || controller.signal.aborted) return;
      const copy = strings[localeRef.current];
      const message = failure instanceof Error ? failure.message : copy.requestFailed;
      if (kind === 'word') {
        setError(message === 'word_complex' ? copy.wordComplex : message === 'word_long' ? copy.limit : copy.wordInvalid);
      } else setError(message);
    }
    finally { if (current === revision.current) { setBusy(null); active.current = null; } }
  }
  async function recheckDraft() {
    const candidate = comparing ? revisionDraft : output;
    if (!source.trim() || !candidate.trim() || tooLong || invalidTerms || busy) return;
    if (!comparing && manualOutput === null) return;
    if (comparing) setComparison(null);
    else setManualAudit(null);
    await run('check', signal => request<Audit>('/api/check', { source, candidate, protected_terms: protectedTerms }, signal), value => {
      if (!validAudit(value)) throw new Error(t.invalidResponse);
      if (comparing) {
        if (!isDocumentAudit(value)) throw new Error(t.invalidResponse);
        setComparison(value);
      } else setManualAudit(value);
    });
  }

  async function rewrite() {
    if (!source.trim() || tooLong || invalidTerms || busy) return;
    if (workingOutput && !window.confirm(t.confirmRewrite)) return;
    setConsent(false);
    await run('rewrite', signal => request<RewriteReport>('/api/rewrite', { text: source, language, candidates, protected_terms: protectedTerms }, signal), value => {
      if (!validReport(value, source)) throw new Error(t.invalidResponse);
      if (value.status === 'failed') void refreshHealth();
      if (workingOutput && (value.status === 'failed' || value.status === 'unchanged')) {
        setError(t.retainedDraft); return;
      }
      setManualOutput(null); setManualAudit(null); setDetectorReport(null); setImported(false);
      setReport(value);
    });
  }
  async function detect() {
    if (!report || !output.trim() || !consent || !health?.detector_configured || busy) return;
    setDetectorReport(null); setImported(false);
    await run('detector', signal => request<DetectorReport>('/api/detect', { source, candidate: output, consent: true }, signal), value => {
      if (!validDetector(value)) throw new Error(t.invalidResponse);
      setDetectorReport(value);
    });
  }
  async function exportWord() {
    const text = comparing ? revisionDraft : output;
    if (!text.trim() || busy) return;
    await run('word', signal => createWord(text, signal), bytes => {
      download(bytes, comparing ? 'revision.docx' : 'rewrite.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    });
  }
  async function importDraft(file?: File, target: 'source' | 'revision' = 'source') {
    if (!file) return;
    function accept(text: string) {
      if (!validText(text) || !text.trim()) { setError(t.unreadable); return; }
      if (Array.from(text).length > 12000) { setError(t.limit); return; }
      if (target === 'revision') {
        if (!revisionDraft || window.confirm(t.confirmReplace)) changeRevision(text);
      } else replaceSource(text);
    }
    if (/\.docx$/i.test(file.name)) {
      if (file.size > 4 * 1024 * 1024) { setError(t.wordInvalid); return; }
      if (!window.confirm(t.confirmWord)) return;
      return run('word', signal => readWord(file, signal), accept);
    }
    if (!/\.(txt|md)$/i.test(file.name)) { setError(t.textTypes); return; }
    if (file.size > 102400) { setError(t.importSize); return; }
    cancel();
    const current = revision.current;
    try {
      const text = await readText(file, true);
      if (current === revision.current) accept(text);
    } catch { if (current === revision.current) setError(t.unreadable); }
  }
  async function importDetector(file?: File) {
    if (!file || !report || !output.trim() || busy) return;
    if (file.size > 1048576) { setError(t.importReportSize); return; }
    const current = revision.current;
    setError('');
    try {
      const parsed: unknown = JSON.parse(await readText(file));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(t.invalidReport);
      const wrapped = 'detector_report' in parsed || 'segments' in parsed;
      const importedReport = wrapped ? 'detector_report' in parsed ? parsed.detector_report : null : parsed;
      if (!importedReport || typeof importedReport !== 'object' || Array.isArray(importedReport)) throw new Error(t.invalidReport);
      if (current !== revision.current) return;
      setDetectorReport(null); setImported(false);
      await run('import', signal => request<DetectorReport>('/api/detector-report', { source, candidate: output, report: importedReport }, signal), value => {
        if (!validDetector(value)) throw new Error(t.invalidResponse);
        setDetectorReport(value); setImported(true);
      });
    } catch (failure) { if (current === revision.current) setError(failure instanceof Error && failure.message === t.invalidReport ? failure.message : t.invalidReport); }
  }

  return {
    t, locale, setLocale, language, changeLanguage, source, changeSource, output, changeOutput,
    manualRevision, recheckDraft, terms, changeTerms, candidates, changeCandidates, health,
    connectionError, refreshHealth, report, detectorReport, imported, consent, setConsent, busy,
    error: error || (tooLong ? t.limit : invalidTerms ? t.termsLimit : ''), tooLong: tooLong || invalidTerms,
    rewrite, detect, importDraft, importDetector, cancel, recovery, saveDraft, openDraft, loadExample, exportWord,
    comparing, switchMode, revisionDraft, changeRevision, comparison, protectedTerms, clearDrafts,
  };
}
export type Workbench = ReturnType<typeof useWorkbench>;
