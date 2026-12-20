import { useState } from 'react';
import type { DocumentAudit, Issue } from '../types';
import type { Workbench } from '../useWorkbench';
import { Issues } from './ContentChecks';
import { Diff } from './Diff';

export function DocumentReview({ audit, work }: { audit: DocumentAudit; work: Workbench }) {
  const { t, locale } = work;
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const byParagraph = new Map<number, Issue[]>();
  for (const issue of audit.issues) {
    const number = issue.paragraph ?? 0;
    const group = byParagraph.get(number) ?? [];
    group.push(issue);
    byParagraph.set(number, group);
  }
  if (audit.scope === 'document') return <div className="content-checks">
    <strong>{t.wholeDocument}</strong>
    <Issues audit={audit} t={t} locale={locale} />
    <Diff original={work.source} output={work.comparing ? work.revisionDraft : work.output} label={t.outputDiff} />
  </div>;
  const global = byParagraph.get(0);
  const flagged = audit.changes.filter(change => byParagraph.has(change.paragraph));
  const canFilter = flagged.length > 0 && flagged.length < audit.changes.length;
  return <div className="content-checks">
    <div className="report-summary">
      <strong role="status">{t.changed} {audit.changes.length} · {t.issueCount} {audit.issues.length}</strong>
      {canFilter && <button className="change-filter" aria-pressed={flaggedOnly}
        onClick={() => setFlaggedOnly(!flaggedOnly)}>{flaggedOnly ? t.showAll : t.risksOnly}</button>}
    </div>
    <p className="muted pairing-note">{t.comparisonLimit}</p>
    {global && <Issues audit={{ ...audit, issues: global }} t={t} locale={locale} />}
    {!audit.changes.length && <p>{t.identical}</p>}
    {!audit.issues.length && <p className="muted">{t.noIssues}</p>}
    {(canFilter && flaggedOnly ? flagged : audit.changes).map(change => {
      const issues = byParagraph.get(change.paragraph);
      return <article className="segment" key={change.paragraph}>
        <div className="segment-heading">
          <strong>{t.paragraph} {change.paragraph}</strong>
          {issues && <span className="risk-label">{t.issueCount} {issues.length}</span>}
        </div>
        <Diff original={change.original} output={change.output} label={t.outputDiff} />
        {issues && <Issues audit={{ ...audit, issues }} t={t} locale={locale} />}
      </article>;
    })}
  </div>;
}
