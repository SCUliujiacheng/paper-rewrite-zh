"""Edit only known Word text spans. Everything else stays in the original package."""

import base64
import io
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from fastapi.testclient import TestClient

from paper_rewrite.app import create_app
from paper_rewrite.word_copy import inspect_docx, revise_docx

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
PART = "word/document.xml"
PLAIN = "<w:p><w:r><w:t>Alpha 5% [1].</w:t></w:r></w:p>"
BOLD = "<w:rPr><w:b/></w:rPr>"
PARA = (
    '<w:p w:rsidR="0012ABCD"><w:pPr><w:jc w:val="center"/></w:pPr>'
    f'<w:r>{BOLD}<w:t xml:space="preserve">原稿 </w:t></w:r>'
    f"<w:r>{BOLD}<w:t>A &amp; B</w:t></w:r></w:p>"
)
FIELD = (
    '<w:p><w:r><w:fldChar w:fldCharType="begin"/><w:instrText>CITATION 1</w:instrText>'
    '<w:fldChar w:fldCharType="separate"/><w:t>[1]</w:t>'
    '<w:fldChar w:fldCharType="end"/></w:r></w:p>'
)
TABLE = f"<w:tbl><w:tr><w:tc>{PLAIN}</w:tc></w:tr></w:tbl>"
PIC = '<w:p><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r></w:p>'
DEFAULT = PLAIN + TABLE + PIC + FIELD + PARA


def package(blocks=DEFAULT, extra=None, settings=""):
    buf = io.BytesIO()
    with ZipFile(buf, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-'
            'officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        archive.writestr(
            PART,
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<w:document xmlns:w="{W}" xmlns:r="urn:r" xmlns:a="urn:a" '
            'xmlns:mc="urn:mc" xmlns:w14="urn:word2010" mc:Ignorable="w14">'
            f"<w:body>{blocks}<w:sectPr/></w:body></w:document>",
        )
        archive.writestr("word/media/img.png", b"synthetic image bytes")
        archive.writestr("word/styles.xml", "<styles/>")
        archive.writestr("word/_rels/document.xml.rels", "<Relationships/>")
        if extra:
            archive.writestr(extra, b"test")
        if settings:
            archive.writestr(
                "word/settings.xml", f'<w:settings xmlns:w="{W}">{settings}</w:settings>'
            )
    return buf.getvalue()


def members(content):
    with ZipFile(io.BytesIO(content)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def test_only_selected_text_in_two_paragraphs_changes():
    doc = package()
    state = inspect_docx(doc)
    assert [b["reason"] for b in state["blocks"]] == ["", "table", "image", "field", ""]
    assert state["blocks"][4]["text"] == "原稿 A & B"
    edits = {1: "Alpha 5% [1] <edited>.", 5: " 改稿 🍏 & B "}
    result = revise_docx(doc, state["sha256"], edits)
    expected = members(doc)
    expected[PART] = (
        expected[PART]
        .replace(b"Alpha 5% [1].", b"Alpha 5% [1] &lt;edited&gt;.", 1)
        .replace("原稿 ".encode(), " 改稿 🍏 &amp; B ".encode())
        .replace(b"A &amp; B", b"")
    )
    assert members(result) == expected
    assert inspect_docx(result)["blocks"][4]["text"] == edits[5]
    assert members(doc)[PART].count(b"Alpha 5% [1].") == 2


@pytest.mark.parametrize(
    "blocks",
    [
        "<w:p><w:r><w:t>Mixed</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>case</w:t></w:r></w:p>",
        "<w:p><w:hyperlink><w:r><w:t>link</w:t></w:r></w:hyperlink></w:p>",
        "<w:p><w:ins><w:r><w:t>change</w:t></w:r></w:ins></w:p>",
        "<w:p><w:r><w:t>E</w:t><w:vertAlign/></w:r></w:p>",
        "<w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>list</w:t></w:r></w:p>",
        '<w:p><w:r><w:t>note</w:t><w:footnoteReference w:id="1"/></w:r></w:p>',
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>',
    ],
)
def test_complex_paragraphs_are_locked_even_if_a_client_forces_an_edit(blocks):
    doc = package(blocks + PLAIN)
    state = inspect_docx(doc)
    assert state["blocks"][0]["reason"]
    with pytest.raises(ValueError, match="word_locked"):
        revise_docx(doc, state["sha256"], {1: "bad", 2: "ok"})


@pytest.mark.parametrize("kind", ["moveFromRange", "moveToRange", "customXmlInsRange", "perm"])
def test_protect_entire_revision_and_permission_ranges(kind):
    start = f'<w:p><w:{kind}Start w:id="5"/></w:p>'
    end = f'<w:p><w:{kind}End w:id="5"/></w:p>'
    state = inspect_docx(package(start + PLAIN + end + PLAIN))
    assert [bool(b["reason"]) for b in state["blocks"]] == [True, True, True, False]


def test_mismatched_range_markers_are_rejected():
    start = '<w:p><w:bookmarkStart w:id="5"/></w:p>'
    end = '<w:p><w:commentRangeEnd w:id="5"/></w:p>'
    with pytest.raises(ValueError, match="word_invalid"):
        inspect_docx(package(start + PLAIN + end + PLAIN))


def test_text_in_properties_does_not_become_body_text():
    strange = "<w:p><w:pPr><w:t>Other</w:t></w:pPr><w:r><w:t>Body</w:t></w:r></w:p>"
    assert inspect_docx(package(strange))["blocks"][0]["reason"] == "format"


def test_cross_paragraph_fields_and_references_cannot_be_rewritten():
    start = '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p>'
    end = '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    refs = "<w:p><w:r><w:t>References</w:t></w:r></w:p>"
    state = inspect_docx(package(start + PLAIN + end + PLAIN + refs + PLAIN))
    assert [b["reason"] for b in state["blocks"]] == [
        "field",
        "field",
        "field",
        "",
        "references",
        "references",
    ]


@pytest.mark.parametrize("path", ["word/vbaProject.bin", "_xmlsignatures/sig1.xml", "../bad"])
def test_unsafe_package_fails_closed(path):
    with pytest.raises(ValueError):
        inspect_docx(package(extra=path))


@pytest.mark.parametrize(
    "settings",
    [
        '<w:documentProtection w:edit="readOnly" w:enforcement="1"/>',
        '<w:writeProtection w:recommended="1"/>',
        "<w:trackRevisions/>",
    ],
)
def test_respect_protected_documents_and_tracking(settings):
    with pytest.raises(ValueError, match="word_protected"):
        inspect_docx(package(settings=settings))
    assert inspect_docx(package(settings='<w:trackRevisions w:val="false"/>'))["blocks"]


def test_no_stale_or_unrepresentable_edits():
    state = inspect_docx(package())
    with pytest.raises(ValueError, match="word_mismatch"):
        revise_docx(package(PLAIN), state["sha256"], {1: "hello"})
    for edits in ({0: "text"}, {2: "table"}, {1: ""}, {1: "new\nline"}, {1: "x\x00y"}):
        doc = package()
        with pytest.raises(ValueError):
            revise_docx(doc, inspect_docx(doc)["sha256"], edits)


def test_in_memory_api_edits_a_copy_and_requires_original_identity():
    doc = package()
    content = base64.b64encode(doc).decode()
    with TestClient(create_app(model=object()), base_url="http://127.0.0.1") as client:
        info = client.post("/api/docx/inspect", json={"content": content}).json()
        payload = {
            "content": content,
            "sha256": info["sha256"],
            "edits": [{"id": 1, "text": "user edit"}],
        }
        response = client.post("/api/docx/revise", json=payload)
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        findings = response.json()["findings"]
        assert findings[0]["id"] == 1
        assert {item["code"] for item in findings[0]["audit"]["issues"]} >= {"numbers", "citations"}
        copy = base64.b64decode(response.json()["content"])
        assert inspect_docx(copy)["blocks"][0]["text"] == "user edit"
        payload["edits"] *= 2
        assert client.post("/api/docx/revise", json=payload).status_code == 422
        assert client.post("/api/docx/inspect", json={"content": "bad"}).status_code == 422
        assert client.post("/api/docx/inspect", json={"content": "bad"}).json() == {
            "detail": "word_invalid"
        }
