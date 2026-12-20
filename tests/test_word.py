"""Plain text Word interchange never modifies the input document."""

import io
from zipfile import ZIP_DEFLATED, ZipFile

import pytest

from paper_rewrite.cli import read_document
from paper_rewrite.word import MAX_ARCHIVE_BYTES, export_docx, import_docx


def package(body, prefix=""):
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr(
            "word/document.xml",
            prefix
            + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + f"<w:body>{body}</w:body></w:document>",
        )
    return buffer.getvalue()


def test_word_draft_interchange_preserves_visible_text_and_newlines(tmp_path):
    text = "    甲组 🍎[1] & <x> \t\nB\n\n\n Methods 1.25%\n\n"
    word = export_docx(text)
    assert import_docx(word) == text
    path = tmp_path / "draft.DOCX"
    path.write_bytes(word)
    assert read_document(path) == text
    assert path.read_bytes() == word
    with ZipFile(io.BytesIO(word)) as archive:
        assert set(archive.namelist()) == {
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
        }


def test_word_preserves_run_order_headings_and_paragraph_boundaries():
    word = package(
        '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>方法</w:t></w:r></w:p>'
        '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>'
        "<w:r><w:t>Group </w:t></w:r><w:r><w:t>A</w:t><w:tab/><w:t>7%</w:t>"
        "<w:br/><w:t>[1]</w:t></w:r></w:p>"
    )
    assert import_docx(word) == "## 方法\n\nGroup A\t7%\n[1]"


@pytest.mark.parametrize(
    "markup",
    [
        "<w:del/>",
        "<w:ins/>",
        "<w:footnoteReference/>",
        "<w:object/>",
        "<w:fldChar/>",
        "<w:drawing/>",
        "<w:tbl/>",
        "<w:numPr/>",
        '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"/>',
        "<w:vertAlign/>",
    ],
)
def test_ambiguous_content_is_never_partially_loaded(markup):
    with pytest.raises(ValueError, match="word_complex"):
        import_docx(package(f"<w:p><w:r><w:t>partial</w:t>{markup}</w:r></w:p>"))


@pytest.mark.parametrize(
    "raw",
    [
        b"invalid",
        b"X" * (MAX_ARCHIVE_BYTES + 1),
        package("<w:p/>"),
        package(
            "<w:p><w:r><w:t>&discard;</w:t></w:r></w:p>", '<!DOCTYPE x [<!ENTITY discard "x">]>'
        ),
        package("<w:p><w:r><w:t>" + "a" * 2100000 + "</w:t></w:r></w:p>"),
    ],
    ids=["corrupt", "archive-limit", "blank", "dtd", "expanded-limit"],
)
def test_invalid_inputs_fail_without_echoing_text(raw):
    with pytest.raises(ValueError, match="word_invalid"):
        import_docx(raw)


def test_large_text_is_rejected_at_export():
    with pytest.raises(ValueError):
        export_docx("x" * 36001)


def test_bom_utf16_text_with_windows_newlines(tmp_path):
    text = "甲组\r\n乙组"
    filename = tmp_path / "sample.md"
    filename.write_bytes(text.encode("utf-16"))
    assert read_document(filename) == text
