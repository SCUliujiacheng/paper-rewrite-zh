"""Conservative DOCX plain-text interchange. Never extract ZIP members to disk."""

import io
import re
import xml.etree.ElementTree as ET
import zlib
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile

MAX_ARCHIVE_BYTES = 4 * 1024 * 1024
MAX_XML_BYTES = 2 * 1024 * 1024
MAX_TEXT = 36000
_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_W = "{" + _NS + "}"
# These may carry data, deleted text or numbering that plain text cannot represent.
_AMBIGUOUS = frozenset(
    """
    ins del delText moveFrom moveTo tbl numPr footnoteReference endnoteReference
    instrText fldChar fldSimple object drawing pict altChunk sym vertAlign vanish
    oMath oMathPara AlternateContent txbxContent softHyphen ruby contentPart
    """.split()
)


class _BodyBuilder(ET.TreeBuilder):
    def doctype(self, name, pubid, system):
        raise ValueError("word_invalid")


def _body_xml(content: bytes) -> bytes:
    if len(content) > MAX_ARCHIVE_BYTES:
        raise ValueError("word_invalid")
    try:
        with ZipFile(io.BytesIO(content)) as archive:
            if archive.namelist().count("word/document.xml") != 1:
                raise ValueError
            member = archive.getinfo("word/document.xml")
            if (
                member.compress_type not in (ZIP_DEFLATED, ZIP_STORED)
                or member.file_size > MAX_XML_BYTES
                or member.flag_bits & 1
            ):
                raise ValueError
            return archive.read(member)
    except (BadZipFile, OSError, ValueError, zlib.error, RuntimeError, EOFError) as error:
        raise ValueError("word_invalid") from error


def _paragraph_text(paragraph: ET.Element) -> str:
    pieces: list[str] = []
    style = paragraph.find(f"{_W}pPr/{_W}pStyle")
    if style is not None:
        name = style.get(_W + "val", "")
        if match := re.fullmatch(r"Heading\s*([1-6])", name, re.I):
            pieces.append("#" * int(match[1]) + " ")
        elif name.lower().startswith(("listnumber", "listbullet")):
            raise ValueError("word_complex")
    # Paragraph properties may contain tab-stop definitions. Only runs hold text.
    for run in paragraph.iter(_W + "r"):
        for node in run:
            if node.tag == _W + "t":
                pieces.append(node.text or "")
            elif node.tag == _W + "tab":
                pieces.append("\t")
            elif node.tag in (_W + "br", _W + "cr"):
                pieces.append("\n")
            elif node.tag == _W + "noBreakHyphen":
                pieces.append("\u2011")
    return "".join(pieces)


def import_docx(content: bytes) -> str:
    try:
        xml = _body_xml(content)
        root = ET.fromstring(xml, parser=ET.XMLParser(target=_BodyBuilder()))
    except (ET.ParseError, LookupError, UnicodeError) as error:
        raise ValueError("word_invalid") from error
    body = root.find(_W + "body")
    if root.tag != _W + "document" or body is None:
        raise ValueError("word_invalid")
    for node in body.iter():
        if node.tag.rpartition("}")[2] in _AMBIGUOUS:
            raise ValueError("word_complex")
    if any(child.tag not in {_W + "p", _W + "sectPr"} for child in body):
        raise ValueError("word_complex")
    text = "\n\n".join(_paragraph_text(p) for p in body.findall(_W + "p"))
    if not text.strip():
        raise ValueError("word_invalid")
    if len(text) > MAX_TEXT:
        raise ValueError("word_long")
    return text


def export_docx(text: str) -> bytes:
    """Create a new body-only document. No source metadata or active content."""
    if (
        not text.strip()
        or len(text) > MAX_TEXT
        or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\uD800-\uDFFF\uFFFE\uFFFF]", text)
    ):
        raise ValueError("word_invalid")
    document = ET.Element("w:document", {"xmlns:w": _NS})
    body = ET.SubElement(document, "w:body")
    for block in text.replace("\r\n", "\n").replace("\r", "\n").split("\n\n"):
        run = ET.SubElement(ET.SubElement(body, "w:p"), "w:r")
        for part in re.split(r"([\n\t])", block):
            if part == "\t":
                ET.SubElement(run, "w:tab")
            elif part == "\n":
                ET.SubElement(run, "w:br")
            elif part:
                ET.SubElement(run, "w:t", {"xml:space": "preserve"}).text = part
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.'
            'relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/'
            'vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        archive.writestr(
            "_rels/.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
            'relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        )
        archive.writestr("word/document.xml", ET.tostring(document, encoding="utf-8"))
    return buffer.getvalue()
