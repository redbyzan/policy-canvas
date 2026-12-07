import posixpath
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile


PART_LIMIT = 2 * 1024 * 1024
TEXT_LIMIT = 32_000
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def read_xml(archive, part):
    item = archive.getinfo(part)
    if item.file_size > PART_LIMIT:
        raise ValueError("Office part is too large")
    with archive.open(item) as stream:
        content = stream.read(PART_LIMIT + 1)
    if len(content) > PART_LIMIT or b"<!DOCTYPE" in content.upper():
        raise ValueError("Unsupported Office XML")
    return ET.fromstring(content)


def text_of(element, tag):
    return "".join(node.text or "" for node in element.iter(tag))


def word_lines(archive):
    document = read_xml(archive, "word/document.xml")
    for paragraph in document.iter(WORD + "p"):
        text = text_of(paragraph, WORD + "t").strip()
        if text:
            yield text


def sheet_lines(archive):
    workbook = read_xml(archive, "xl/workbook.xml")
    links = read_xml(archive, "xl/_rels/workbook.xml.rels")
    locations = {link.get("Id"): link.get("Target", "") for link in links
                 if link.get("TargetMode") != "External"}
    try:
        strings = [text_of(item, SHEET + "t") for item in read_xml(archive, "xl/sharedStrings.xml")]
    except KeyError:
        strings = []

    for sheet in workbook.iter(SHEET + "sheet"):
        target = locations.get(sheet.get(REL + "id"), "")
        path = posixpath.normpath(target[1:] if target.startswith("/") else "xl/" + target)
        if not path.startswith("xl/worksheets/"):
            continue
        document = read_xml(archive, path)
        yield "[" + sheet.get("name", "Sheet") + "]"
        for row in document.iter(SHEET + "row"):
            cells = []
            for cell in row.iter(SHEET + "c"):
                value = cell.findtext(SHEET + "v", "") or text_of(cell, SHEET + "t")
                if cell.get("t") == "s" and value:
                    index = int(value)
                    value = strings[index] if 0 <= index < len(strings) else ""
                if value:
                    cells.append(cell.get("r", "") + " " + value)
            if cells:
                yield " | ".join(cells)


def main():
    format, filename = sys.argv[1:]
    remaining = TEXT_LIMIT
    with ZipFile(filename) as archive:
        lines = word_lines(archive) if format == "docx" else sheet_lines(archive)
        for line in lines:
            portion = (line + "\n")[:remaining]
            sys.stdout.buffer.write(portion.encode("utf-8"))
            remaining -= len(portion)
            if not remaining:
                break


if __name__ == "__main__":
    main()
