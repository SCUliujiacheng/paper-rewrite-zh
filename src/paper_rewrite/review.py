"""Check two drafts without inference. Keep document-wide and local evidence."""

from typing import Literal

from pydantic import BaseModel

from .documents import Segment, split_document
from .guards import Issue, audit
from .pipeline import text_hash


class ReviewIssue(Issue):
    # One-based, excluding empty blocks. None means the entire document.
    paragraph: int | None = None


class Change(BaseModel):
    paragraph: int
    original: str
    output: str


class DocumentAudit(BaseModel):
    blocked: bool
    issues: list[ReviewIssue]
    requires_review: Literal[True] = True
    scope: Literal["paragraphs", "document"]
    changes: list[Change]
    source_sha256: str
    output_sha256: str


def _blocks(text: str) -> list[Segment]:
    # Ignore leading empty segments and line-ending conventions for alignment only.
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    return [part for part in split_document(normalized) if part.text.strip()]


def check_documents(
    source: str, candidate: str, protected_terms: list[str] | None = None
) -> DocumentAudit:
    """Check matching blocks in order. Never guess pairings after structural changes."""
    global_result = audit(source, candidate, protected_terms)
    issues: list[ReviewIssue] = []
    changes: list[Change] = []
    aligned = False
    if source.strip() and candidate.strip():
        try:
            before = _blocks(source)
            after = _blocks(candidate)
        except ValueError:
            # Larger CLI documents and long manual edits still get whole-text checks.
            issues.append(
                ReviewIssue(
                    code="paragraph_limit",
                    severity="warning",
                    before=str(len(source)),
                    after=str(len(candidate)),
                )
            )
        else:
            aligned = [part.rewriteable for part in before] == [part.rewriteable for part in after]
            if not aligned:
                issues.append(
                    ReviewIssue(
                        code="paragraph_alignment",
                        severity="warning",
                        before=str(len(before)),
                        after=str(len(after)),
                    )
                )
            else:
                for n, (old, new) in enumerate(zip(before, after, strict=True), 1):
                    if old.text == new.text:
                        continue
                    changes.append(Change(paragraph=n, original=old.text, output=new.text))
                    if not old.rewriteable:
                        issues.append(
                            ReviewIssue(
                                code="structure_changed",
                                severity="warning",
                                paragraph=n,
                                before=old.text,
                                after=new.text,
                            )
                        )
                    local = audit(old.text, new.text, protected_terms)
                    issues.extend(
                        ReviewIssue(**issue.model_dump(), paragraph=n) for issue in local.issues
                    )

    # Retain evidence spanning block boundaries, e.g. a multiline protected term.
    # Where both checks flag the same rule, display the more specific findings.
    located = {issue.code for issue in issues if issue.paragraph is not None}
    # A cross-paragraph swap is already identified more precisely at each site.
    if "numbers" in located:
        located.add("number_order")
    if "citations" in located:
        located.add("citation_order")
    issues.extend(
        ReviewIssue(**issue.model_dump())
        for issue in global_result.issues
        if issue.code not in located
    )
    return DocumentAudit(
        blocked=any(issue.severity == "error" for issue in issues),
        issues=issues,
        scope="paragraphs" if aligned else "document",
        changes=changes,
        source_sha256=text_hash(source),
        output_sha256=text_hash(candidate),
    )
