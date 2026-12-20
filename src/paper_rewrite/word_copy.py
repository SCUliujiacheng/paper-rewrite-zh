"""Edit a narrow DOCX subset in memory, preserving untouched package members and XML."""

import hashlib
import io
import re
import xml.etree.ElementTree as ET
import zlib
from xml.parsers import expat
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile

from .documents import _reference_heading
from .word import _W, _BodyBuilder

MAX_PACKAGE = 12 * 1024 * 1024
MAX_EXPANDED = 48 * 1024 * 1024
PART = "word/document.xml"
_TYPES = "[Content_Types].xml"
_MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
_OPEN = re.compile(rb"""<[\w:.-]+(?:\s+xml:space\s*=\s*["']preserve['"])?\s*>""")
_BREAK = re.compile(r"[\x00-\x1f\x85\u2028\u2029\ud800-\udfff\ufffe\uffff]")
_RANGE = re.compile(r"(bookmark|perm|\w+Range)(Start|End)")
_LOCK = {
    "table": {"tbl"},
    "image": {"drawing", "pict", "object"},
    "field": {
        "fldChar",
        "fldSimple",
        "instrText",
        "hyperlink",
        "footnoteReference",
        "endnoteReference",
        "sdt",
    },
    "format": {
        "ins",
        "del",
        "numPr",
        "outlineLvl",
        "vanish",
        "vertAlign",
        "sectPr",
        "moveFrom",
        "moveTo",
        "pPrChange",
        "rPrChange",
        "oMath",
        "oMathPara",
    },
}
# Bounds for the two JSON routes carrying a complete 12 MiB package in base64.
REQUEST_LIMIT = 20 * 1024 * 1024


def _xml(raw: bytes) -> ET.Element:
    if len(raw) > 4 * 1024 * 1024:
        raise ValueError("word_invalid")
    try:
        raw.decode("utf-8-sig")
        return ET.fromstring(raw, parser=ET.XMLParser(target=_BodyBuilder()))
    except (ET.ParseError, LookupError, UnicodeError, ValueError) as error:
        raise ValueError("word_invalid") from error


def _parts(doc: bytes) -> dict[str, bytes]:
    if len(doc) > MAX_PACKAGE:
        raise ValueError("word_invalid")
    parts = {}
    names = set()
    try:
        with ZipFile(io.BytesIO(doc)) as archive:
            entries = archive.infolist()
            if len(entries) > 2048 or sum(i.file_size for i in entries) > MAX_EXPANDED:
                raise ValueError
            for member in entries:
                name = member.filename.casefold()
                if (
                    name in names
                    or name.startswith(("/", "_xmlsignatures/"))
                    or ".." in name.split("/")
                    or "\\" in name
                    or ":" in name
                    or name.endswith("vbaproject.bin")
                    or "activex/" in name
                    or member.flag_bits & 1
                    or member.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
                ):
                    raise ValueError
                names.add(name)
                parts[member.filename] = archive.read(member)
    except (BadZipFile, OSError, ValueError, zlib.error, RuntimeError, EOFError) as error:
        raise ValueError("word_invalid") from error
    if PART not in parts or _TYPES not in parts:
        raise ValueError("word_invalid")
    types = _xml(parts[_TYPES])
    if any(
        re.search("macroenabled|vbaproject|digital-signature", t.get("ContentType", ""), re.I)
        for t in types
    ):
        raise ValueError("word_invalid")
    if [t.get("ContentType") for t in types if t.get("PartName") == "/" + PART] != [_MAIN]:
        raise ValueError("word_invalid")
    # Edits replace runs directly. Never bypass a read-only policy or skip an
    # author's request to track changes by presenting the output as a revision.
    settings = {
        t.get("PartName", "").lstrip("/")
        for t in types
        if t.get("ContentType", "").endswith("wordprocessingml.settings+xml")
    }
    if "word/settings.xml" in parts:
        settings.add("word/settings.xml")
    for name in settings:
        for node in _xml(parts.get(name, b"")).iter():
            if node.tag in {
                _W + "documentProtection",
                _W + "trackRevisions",
                _W + "writeProtection",
            }:
                attr = "enforcement" if node.tag == _W + "documentProtection" else "val"
                if node.get(_W + attr, "1").lower() not in {"0", "false", "off"}:
                    raise ValueError("word_protected")
    return parts


def _offsets(xml: bytes, root: ET.Element) -> dict[ET.Element, int]:
    # Keep original bytes. Re-serializing the tree can invalidate mc:Ignorable
    # namespace prefixes or discard producer-specific markup and comments.
    offsets = []
    parser = expat.ParserCreate(namespace_separator="}")

    def on_start(tag, attributes):
        if "{" + tag == _W + "t":
            offsets.append(parser.CurrentByteIndex)

    parser.StartElementHandler = on_start
    try:
        # _xml has already rejected DTDs and unsupported encodings.
        parser.Parse(xml, True)
        return dict(zip(root.iter(_W + "t"), offsets, strict=True))
    except (expat.ExpatError, ValueError) as error:
        raise ValueError("word_invalid") from error


def _reason(block: ET.Element, text: str, tags: set[str]) -> str:
    for reason, special in _LOCK.items():
        if special & tags:
            return reason
    if block.tag != _W + "p" or not text.strip() or _BREAK.search(text) or len(text) > 12000:
        return "format"
    style = block.find(f"{_W}pPr/{_W}pStyle")
    if style is not None and style.get(_W + "val", "").lower().startswith(
        ("heading", "title", "subtitle", "caption", "list", "toc", "bibliography")
    ):
        return "format"
    if any(child.tag not in {_W + "r", _W + "pPr"} for child in block):
        return "format"
    if list(block.iter(_W + "t")) != block.findall(f"{_W}r/{_W}t"):
        return "format"
    styles = set()
    for run in block.findall(_W + "r"):
        if any(node.tag not in {_W + "rPr", _W + "t"} for node in run):
            return "format"
        if any(node.text for node in run.findall(_W + "t")):
            props = run.find(_W + "rPr")
            styles.add(ET.tostring(props) if props is not None else b"")
    return "" if len(styles) == 1 else "format"


def _index(xml: bytes):
    root = _xml(xml)
    body = root.find(_W + "body")
    if root.tag != _W + "document" or body is None or len(body) > 5000:
        raise ValueError("word_invalid")
    offsets = _offsets(xml, root)
    blocks = []
    spans = {}
    references = False
    fields = 0
    ranges = set()
    for number, block in enumerate(body, 1):
        if block.tag == _W + "sectPr":
            continue
        tags = set()
        protected = bool(fields or ranges)
        for node in block.iter():
            tag = node.tag.rpartition("}")[2]
            tags.add(tag)
            if tag == "fldChar":
                kind = node.get(_W + "fldCharType")
                fields += int(kind == "begin") - int(kind == "end")
                if fields < 0:
                    raise ValueError("word_invalid")
                protected = True
            # Bookmarks, comments, tracked moves and permission ranges may
            # overlap. Closing one must never unlock the middle of another.
            if marker := _RANGE.fullmatch(tag):
                key = (marker[1], node.get(_W + "id"))
                if not key[1] or (marker[2] == "Start") == (key in ranges):
                    raise ValueError("word_invalid")
                if marker[2] == "Start":
                    ranges.add(key)
                else:
                    ranges.remove(key)
                protected = True
        nodes = [node for node in block.iter(_W + "t") if node.text]
        text = "".join(node.text or "" for node in nodes)
        references |= block.tag == _W + "p" and _reference_heading(text)
        reason = (
            "references" if references else "field" if protected else _reason(block, text, tags)
        )
        if not reason:
            active = []
            for node in nodes:
                tag_start = offsets[node]
                start = _OPEN.match(xml, tag_start)
                if not start:
                    reason = "format"
                    break
                end = xml.find(b"<", start.end())
                if end < 0 or not xml.startswith(b"</", end):
                    reason = "format"
                    break
                active.append((tag_start, start.end(), end))
            if not reason:
                spans[number] = active
        blocks.append({"id": number, "text": text if not reason else text[:150], "reason": reason})
    if fields or ranges or not blocks:
        raise ValueError("word_invalid")
    return blocks, spans


def inspect_docx(doc: bytes) -> dict:
    blocks, _ = _index(_parts(doc)[PART])
    return {"sha256": hashlib.sha256(doc).hexdigest(), "blocks": blocks}


def revise_docx(doc: bytes, sha256: str, edits: dict[int, str]) -> bytes:
    if hashlib.sha256(doc).hexdigest() != sha256:
        raise ValueError("word_mismatch")
    parts = _parts(doc)
    xml = parts[PART]
    source, spans = _index(xml)
    if not edits or not edits.keys() <= spans.keys():
        raise ValueError("word_locked")
    changes = []
    for number, value in edits.items():
        if not value.strip() or len(value) > 12000 or _BREAK.search(value):
            raise ValueError("word_invalid_text")
        for index, (tag, start, end) in enumerate(spans[number]):
            # Runs with different formatting are locked. Keep the original run
            # properties and use only the first text node for the new paragraph.
            replacement = escape(value).encode("utf-8") if index == 0 else b""
            if index == 0 and value != value.strip() and b"xml:space" not in xml[tag:start]:
                replacement = b' xml:space="preserve">' + replacement
                start -= 1
            changes.append((start, end, replacement))
    chunks = []
    cursor = 0
    for start, end, replacement in sorted(changes):
        chunks.extend((xml[cursor:start], replacement))
        cursor = end
    parts[PART] = b"".join([*chunks, xml[cursor:]])
    blocks, remaining = _index(parts[PART])
    actual = {b["id"]: b["text"] for b in blocks}
    if remaining.keys() != spans.keys() or any(
        actual.get(b["id"]) != edits.get(b["id"], b["text"]) for b in source
    ):
        raise ValueError("word_mismatch")
    result = io.BytesIO()
    with ZipFile(result, "w", compression=ZIP_DEFLATED) as archive:
        for name, content in parts.items():
            archive.writestr(name, content)
    if result.tell() > MAX_PACKAGE:
        raise ValueError("word_invalid")
    return result.getvalue()
