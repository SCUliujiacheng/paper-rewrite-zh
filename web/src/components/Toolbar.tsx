import { useRef } from 'react';
import type { Language } from '../types';
import type { Workbench } from '../useWorkbench';
import { Icon } from './Icon';

const accepted = '.txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function Toolbar({ work }: { work: Workbench }) {
  const file = useRef<HTMLInputElement>(null);
  const revision = useRef<HTMLInputElement>(null);
  const { t, comparing } = work;
  return <><div className="toolbar">
    <div className="toolbar-group">
      <button onClick={() => file.current?.click()}><Icon name="file" />{comparing ? t.importSource : t.importText}</button>
      <input ref={file} className="visually-hidden" type="file" accept={accepted} aria-label={t.importTextFile} onChange={event => { void work.importDraft(event.target.files?.[0]); event.target.value = ''; }} />
      {comparing ? <>
        <button onClick={() => revision.current?.click()}><Icon name="file" />{t.importRevision}</button>
        <input ref={revision} className="visually-hidden" type="file" accept={accepted} aria-label={t.revisionFile} onChange={event => { void work.importDraft(event.target.files?.[0], 'revision'); event.target.value = ''; }} />
      </> : <button aria-describedby="example-notice" onClick={work.loadExample}><Icon name="folder" />{t.example}</button>}
      <button onClick={work.clearDrafts}><Icon name="trash" />{t.clear}</button>
    </div>
    {!comparing && <div className="toolbar-group selectors">
      <select aria-label={t.textLanguage} value={work.language} onChange={event => work.changeLanguage(event.target.value as Language)}><option value="zh">中文</option><option value="en">English</option></select>
      <select aria-label={t.candidates} value={work.candidates} onChange={event => work.changeCandidates(Number(event.target.value))}>{[1, 2, 3].map(count => <option key={count} value={count}>{t.candidates} {count}</option>)}</select>
    </div>}
  </div>
    <p className="example-notice" role="note">{t.importHint} {!comparing && <span id="example-notice">{t.exampleNotice}</span>}</p>
    {work.busy === 'word' && <div className="connection-warning"><span role="status">{t.wordProcessing}</span><button onClick={work.cancel}>{t.cancel}</button></div>}
    <DraftFiles work={work} />
  </>;
}

function DraftFiles({ work }: { work: Workbench }) {
  const file = useRef<HTMLInputElement>(null);
  const { t, recovery } = work;
  return <>
    <div className="draft-files">
      <div className="draft-buttons">
        <button disabled={!recovery.hasDraft} onClick={work.saveDraft} aria-describedby="draft-note">{t.saveDraft}</button>
        <button onClick={() => file.current?.click()}>{t.openDraft}</button>
        <input type="file" hidden ref={file} accept=".json,application/json" aria-label={t.openDraftFile}
          onChange={event => { void work.openDraft(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      <label>
        <input type="checkbox" role="switch" checked={recovery.enabled} aria-describedby="draft-note"
          onChange={event => recovery.changeRecovery(event.target.checked)} />
        {t.recovery}
      </label>
      <span id="draft-note">{recovery.enabled ? t.recoveryNote : t.draftNote}</span>
    </div>
    {recovery.failed && <p role="alert" className="error-banner">{t.recoveryFailed}</p>}
  </>;
}
