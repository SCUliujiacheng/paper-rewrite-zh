"""Two-draft checks use only local rules, including across-paragraph swaps."""

import json

from fastapi.testclient import TestClient

from paper_rewrite.app import create_app
from paper_rewrite.cli import main
from paper_rewrite.guards import audit
from paper_rewrite.pipeline import text_hash
from paper_rewrite.review import check_documents


def test_swapped_values_and_citations_cannot_cancel_across_paragraphs():
    source = "\r\n# 结果\r\n\r\n甲组为17% [1]。\r\n\r\n乙组为22% [2]。\r\n"
    candidate = "# 结果\n\n甲组为22% [2]。\n\n乙组为17% [1]。"
    global_result = audit(source, candidate)
    assert not global_result.blocked
    assert {item.code for item in global_result.issues} == {"number_order", "citation_order"}
    result = check_documents(source, candidate)
    assert result.blocked and result.requires_review
    assert result.source_sha256 == text_hash(source)
    assert result.output_sha256 == text_hash(candidate)
    assert [item.paragraph for item in result.changes] == [2, 3]
    assert result.changes[0].original == "甲组为17% [1]。"
    assert result.changes[0].output == "甲组为22% [2]。"
    assert {(item.paragraph, item.code) for item in result.issues} == {
        (2, "numbers"),
        (3, "numbers"),
        (2, "citations"),
        (3, "citations"),
    }


def test_protected_terms_and_warning_only_swaps():
    source = "A may change.\n\nB remains stable."
    candidate = "B may change.\n\nA remains stable."
    result = check_documents(source, candidate, ["A"])
    assert result.blocked
    assert [(issue.code, issue.paragraph) for issue in result.issues] == [
        ("protected_terms", 1),
        ("protected_terms", 2),
    ]
    result = check_documents(source, "A changes.\n\nB may remain stable.")
    assert not result.blocked
    assert [issue.code for issue in result.issues] == ["certainty", "certainty"]


def test_same_paragraph_number_and_citation_reordering_calls_for_review():
    source = "甲组5次，乙组7次，丙组5次。\n\nA [1] and B [2]."
    revision = "甲组7次，乙组5次，丙组5次。\n\nA [2] and B [1]."
    result = check_documents(source, revision)
    assert not result.blocked
    assert [(issue.code, issue.paragraph, issue.severity) for issue in result.issues] == [
        ("number_order", 1, "warning"),
        ("citation_order", 2, "warning"),
    ]
    assert result.issues[0].before == "#1 5次 · #2 7次"
    assert result.issues[0].after == "#1 7次 · #2 5次"
    assert result.issues[1].before == "#1 [1] · #2 [2]"


def test_order_warning_when_paragraphs_cannot_be_paired():
    result = check_documents("A: 12%.\n\nB: 13%.", "A: 13%. B: 12%.")
    assert result.scope == "document"
    assert {issue.code for issue in result.issues} == {"paragraph_alignment", "number_order"}
    assert all(issue.paragraph is None for issue in result.issues)


def test_unchanged_order_with_equivalent_quantity_forms_does_not_raise_an_alarm():
    assert not check_documents("样本有五个，其余有7个。", "样本有5个，其余有7个。").issues


def test_ambiguous_alignment_keeps_document_checks_without_guessing_pairs():
    source = "Group A: 17%.\n\nGroup B: 22%."
    for candidate in ["Group A: 10%. Group B: 22%.", "# Group A: 10%.\n\nGroup B: 22%."]:
        result = check_documents(source, candidate)
        assert result.blocked and not result.changes
        assert result.scope == "document"
        assert {issue.code for issue in result.issues} == {"numbers", "paragraph_alignment"}
        assert all(issue.paragraph is None for issue in result.issues)


def test_over_limit_and_empty_drafts_retain_existing_checks():
    long = "x" * 1001
    result = check_documents(long, long + " 7")
    assert result.blocked and result.scope == "document"
    assert {issue.code for issue in result.issues} == {"numbers", "paragraph_limit"}
    result = check_documents("Hello", "")
    assert result.blocked and result.issues[0].code == "invalid_output"


def test_structure_and_prose_diffs_are_visible_without_duplicate_global_issues():
    result = check_documents("# Data\n\nA test.\n\nCount 2", "# Stats\n\nOne test.\n\nCount 3")
    assert [item.paragraph for item in result.changes] == [1, 2, 3]
    assert [(issue.code, issue.severity, issue.paragraph) for issue in result.issues] == [
        ("structure_changed", "warning", 1),
        ("numbers", "error", 3),
    ]
    assert not check_documents("Text.\n\nOther.", "Text.\r\n\r\nOther.").changes


def test_whole_document_checks_survive_local_comparison():
    result = check_documents("A\n\nB", "A\n\nC", ["A\n\nB"])
    assert result.blocked
    assert result.issues[0].code == "protected_terms"
    assert result.issues[0].paragraph is None


def test_api_and_cli_share_local_report_without_generation(tmp_path, capsys):
    source = tmp_path / "source.md"
    candidate = tmp_path / "candidate.md"
    source.write_text("甲组5次。\n\n乙组7次。", encoding="utf-8", newline="")
    candidate.write_text("甲组7次。\n\n乙组5次。", encoding="utf-8", newline="")
    assert main(["check", str(source), str(candidate)]) == 2
    report = json.loads(capsys.readouterr().out)
    assert report["issues"][0]["paragraph"] == 1
    app = create_app(model=object(), detector=object())
    with TestClient(app, base_url="http://127.0.0.1") as c:
        response = c.post(
            "/api/check",
            json={
                "source": source.read_text(encoding="utf-8"),
                "candidate": candidate.read_text(encoding="utf-8"),
            },
        )
    assert response.json() == report
