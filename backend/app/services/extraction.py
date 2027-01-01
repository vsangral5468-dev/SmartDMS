"""Text extraction, streaming chunks, and metadata candidates for SmartDMS."""

from __future__ import annotations

import csv
import re
from collections import Counter
from collections.abc import Iterator
from itertools import pairwise
from pathlib import Path

from app.services.ocr import recognize_image

DEFAULT_CHUNK_WORDS = 1000
DEFAULT_OVERLAP_WORDS = 150
METADATA_SAMPLE_LIMIT = 500_000

SUPPORTED_EXTENSIONS = {
    ".pdf", ".docx", ".xlsx", ".xls", ".csv",
    ".pptx", ".txt", ".md", ".png", ".jpg", ".jpeg",
    ".tif", ".tiff", ".bmp",
}


def _ocr_image(path: Path) -> str:
    """OCR a raster image using the locally installed Tesseract engine."""
    try:
        import pytesseract
        from PIL import Image, ImageSequence
    except ImportError as exc:
        raise RuntimeError(
            "Image OCR requires pytesseract and Pillow. Install backend dependencies."
        ) from exc

    try:
        page_text = []
        with Image.open(path) as image:
            for page_number, frame in enumerate(ImageSequence.Iterator(image), start=1):
                result = recognize_image(frame)
                if result.text.strip():
                    page_text.append(
                        f"[Image page {page_number}; OCR: {result.engine}; "
                        f"confidence: {result.confidence}; "
                        f"review_required: {result.review_required}]\n{result.text}"
                    )
        return "\n\n".join(page_text)
    except pytesseract.TesseractNotFoundError as exc:
        raise RuntimeError(
            "Tesseract OCR is not installed or is missing from PATH. "
            "See docs/TESSERACT_SETUP_WINDOWS.md."
        ) from exc


def _ocr_pdf_page(page) -> str:
    """Render and OCR one PDF page when its embedded text is missing or weak."""
    try:
        from io import BytesIO

        import pymupdf as fitz
        import pytesseract
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError(
            "Scanned PDF OCR requires PyMuPDF, pytesseract, and Pillow."
        ) from exc

    pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    with Image.open(BytesIO(pixmap.tobytes("png"))) as image:
        try:
            result = recognize_image(image)
            if not result.text.strip():
                return ""
            return (
                f"[OCR: {result.engine}; confidence: {result.confidence}; "
                f"review_required: {result.review_required}]\n"
                f"{result.text}"
            )
        except pytesseract.TesseractNotFoundError as exc:
            raise RuntimeError(
                "Tesseract OCR is not installed or is missing from PATH. "
                "See docs/TESSERACT_SETUP_WINDOWS.md."
            ) from exc



def _group_pdf_words_into_lines(words: list[tuple]) -> list[list[tuple]]:
    """Group PyMuPDF word tuples into visual lines using their Y coordinates."""
    ordered = sorted(words, key=lambda item: ((item[1] + item[3]) / 2, item[0]))
    lines: list[list[tuple]] = []
    line_centres: list[float] = []
    for word in ordered:
        centre_y = (float(word[1]) + float(word[3])) / 2
        # A small tolerance handles font/box-height differences on the same line.
        match = next(
            (index for index in range(len(lines))
             if abs(line_centres[index] - centre_y) <= 3.5),
            None,
        )
        if match is None:
            lines.append([word])
            line_centres.append(centre_y)
        else:
            lines[match].append(word)
            line_centres[match] = sum(
                (float(item[1]) + float(item[3])) / 2 for item in lines[match]
            ) / len(lines[match])
    return [sorted(line, key=lambda item: item[0]) for _, line in sorted(
        zip(line_centres, lines), key=lambda pair: pair[0]
    )]


def _split_pdf_line(line: list[tuple], gap_points: float = 36.0) -> list[list[tuple]]:
    """Split one visual line into horizontal text runs at large X gaps."""
    if not line:
        return []
    runs: list[list[tuple]] = [[line[0]]]
    previous_right = float(line[0][2])
    for word in line[1:]:
        if float(word[0]) - previous_right >= gap_points:
            runs.append([word])
        else:
            runs[-1].append(word)
        previous_right = max(previous_right, float(word[2]))
    return runs


def _format_pdf_words(words: list[tuple]) -> str:
    """Render coordinate-ordered words while preserving visual line breaks."""
    lines = _group_pdf_words_into_lines(words)
    return "\n".join(" ".join(str(word[4]) for word in line) for line in lines).strip()


def _extract_pdf_page_layout(page) -> str:
    """Extract a digital PDF page in reading order, retaining detected tables.

    Table detection is performed first. Words inside detected table bounds are
    excluded from ordinary text so table contents are not duplicated.
    """
    words = list(page.get_text("words", sort=False))
    if not words:
        return (page.get_text("text") or "").strip()

    table_regions: list[tuple[tuple[float, float, float, float], list[list[str]]]] = []
    try:
        finder = page.find_tables()
        for table in finder.tables:
            rows = table.extract()
            cleaned_rows = [
                [" ".join(str(cell or "").split()) for cell in row]
                for row in rows
            ]
            if cleaned_rows and any(any(cell for cell in row) for row in cleaned_rows):
                rect = table.bbox
                table_regions.append(((float(rect[0]), float(rect[1]),
                                       float(rect[2]), float(rect[3])), cleaned_rows))
    except Exception:
        # Table detection is an enhancement; ordinary text extraction must survive
        # PDFs with unsupported or malformed table geometry.
        table_regions = []

    outside_words = []
    for word in words:
        x0, y0, x1, y1, _text = word[:5]
        centre_x = (float(x0) + float(x1)) / 2
        centre_y = (float(y0) + float(y1)) / 2
        if any(x0b - 1 <= centre_x <= x1b + 1 and
               y0b - 1 <= centre_y <= y1b + 1
               for (x0b, y0b, x1b, y1b), _rows in table_regions):
            continue
        outside_words.append(word)

    lines = _group_pdf_words_into_lines(outside_words)
    line_runs = [_split_pdf_line(line) for line in lines]

    # A page is considered multi-column only when a repeated wide horizontal
    # gutter is visible on at least two separate visual lines. A single large
    # gap is not enough (it may simply be paragraph spacing).
    candidate_gaps: list[tuple[float, float]] = []
    for runs in line_runs:
        if len(runs) >= 2:
            for left_run, right_run in pairwise(runs):
                gap_left = max(float(word[2]) for word in left_run)
                gap_right = min(float(word[0]) for word in right_run)
                if gap_right - gap_left >= 36.0:
                    candidate_gaps.append(((gap_left + gap_right) / 2,
                                           (float(left_run[0][1]) + float(left_run[0][3])) / 2))

    column_boundary = None
    if len(candidate_gaps) >= 2:
        xs = sorted(item[0] for item in candidate_gaps)
        # Median of observed gutter centres; avoids dependence on page margins.
        column_boundary = xs[len(xs) // 2]

    text_parts: list[str] = []
    if column_boundary is None:
        ordinary_text = _format_pdf_words(outside_words)
        if ordinary_text:
            text_parts.append(ordinary_text)
    else:
        spanning: list[tuple[float, str]] = []
        left_words: list[tuple] = []
        right_words: list[tuple] = []
        for line in lines:
            runs = _split_pdf_line(line)
            if len(runs) >= 2:
                for run in runs:
                    midpoint = (min(float(w[0]) for w in run) +
                                max(float(w[2]) for w in run)) / 2
                    (left_words if midpoint < column_boundary else right_words).extend(run)
            else:
                run = runs[0] if runs else []
                if not run:
                    continue
                min_x = min(float(w[0]) for w in run)
                max_x = max(float(w[2]) for w in run)
                centre_y = sum((float(w[1]) + float(w[3])) / 2 for w in run) / len(run)
                if min_x < column_boundary < max_x:
                    spanning.append((centre_y, " ".join(str(w[4]) for w in run)))
                elif max_x <= column_boundary:
                    left_words.extend(run)
                else:
                    right_words.extend(run)

        # Full-width headings appear at their vertical position; then read each
        # column top-to-bottom. This matches conventional document reading order.
        for _y, value in sorted(spanning):
            if value:
                text_parts.append(value)
        left_text = _format_pdf_words(left_words)
        right_text = _format_pdf_words(right_words)
        if left_text:
            text_parts.append(left_text)
        if right_text:
            text_parts.append(right_text)

    for table_number, (_bbox, rows) in enumerate(table_regions, start=1):
        table_lines = [f"[Table {table_number}]"]
        for row in rows:
            values = [cell for cell in row]
            if any(values):
                table_lines.append(" | ".join(values))
        text_parts.append("\n".join(table_lines))

    return "\n\n".join(part for part in text_parts if part).strip()


STOP_WORDS = {
    "about", "after", "again", "against", "also", "among", "been",
    "being", "between", "both", "could", "does", "each", "from",
    "have", "into", "more", "most", "other", "over", "same",
    "should", "some", "such", "than", "that", "their", "them",
    "then", "there", "these", "they", "this", "those", "through",
    "under", "very", "were", "what", "when", "where", "which",
    "while", "will", "with", "would", "your", "shall", "hereby",
    "thereof", "therein", "pursuant", "regarding", "subject",
    "office", "department", "government", "please", "kindly",
    "copy", "dated", "reference", "number", "enclosed",
}


def _iter_blocks(file_path: Path) -> Iterator[str]:
    """Yield extracted text blocks without loading the entire file."""

    path = Path(file_path)
    ext = path.suffix.lower()

    if not path.is_file():
        raise FileNotFoundError(f"Document not found: {path}")

    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(f"Unsupported document extension: {ext or '(none)'}")

    if ext in {".txt", ".md"}:
        with path.open("r", encoding="utf-8-sig", errors="replace") as stream:
            for line in stream:
                if line.strip():
                    yield line.strip()
        return

    if ext == ".csv":
        with path.open(
            "r",
            encoding="utf-8-sig",
            errors="replace",
            newline="",
        ) as stream:
            reader = csv.reader(stream)
            for row in reader:
                values = [str(value).strip() for value in row if value is not None]
                if values:
                    yield " | ".join(values)
        return

    if ext == ".pdf":
        try:
            import pymupdf
        except ImportError as exc:
            raise RuntimeError(
                "PDF extraction requires PyMuPDF. Install backend dependencies."
            ) from exc

        document = pymupdf.open(str(path))
        try:
            for page_number, page in enumerate(document, start=1):
                page_text = _extract_pdf_page_layout(page)
                clean_text = page_text.strip()

                # OCR only when native text is absent, or when a page has image
                # content and its native text layer is unusually short.
                has_images = bool(page.get_images(full=True))
                should_ocr = not clean_text or (has_images and len(clean_text) < 200)
                if should_ocr:
                    ocr_text = _ocr_pdf_page(page)
                    if ocr_text.strip() and (
                        not clean_text
                        or len(ocr_text.strip()) > max(40, int(len(clean_text) * 1.2))
                    ):
                        page_text = ocr_text

                if page_text.strip():
                    yield f"[Page {page_number}]\n{page_text}"
        finally:
            document.close()
        return

    if ext in {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}:
        image_text = _ocr_image(path)
        if image_text:
            yield f"[Image: {path.name}]\n{image_text}"
        return

    if ext == ".docx":
        try:
            from docx import Document
        except ImportError as exc:
            raise RuntimeError("DOCX extraction requires python-docx.") from exc

        document = Document(str(path))
        for paragraph in document.paragraphs:
            if paragraph.text.strip():
                yield paragraph.text.strip()

        for table_number, table in enumerate(document.tables, start=1):
            yield f"[Table {table_number}]"
            for row in table.rows:
                values = [cell.text.strip() for cell in row.cells]
                if any(values):
                    yield " | ".join(values)
        return

    if ext == ".xlsx":
        try:
            from openpyxl import load_workbook
        except ImportError as exc:
            raise RuntimeError("XLSX extraction requires openpyxl.") from exc

        workbook = load_workbook(
            filename=str(path),
            read_only=True,
            data_only=True,
        )
        try:
            for worksheet in workbook.worksheets:
                yield f"[Sheet: {worksheet.title}]"
                for row in worksheet.iter_rows(values_only=True):
                    values = [
                        str(value).strip()
                        for value in row
                        if value is not None
                    ]
                    if values:
                        yield " | ".join(values)
        finally:
            workbook.close()
        return

    if ext == ".xls":
        try:
            from importlib import import_module

            xlrd = import_module("xlrd")
        except ImportError as exc:
            raise RuntimeError(
                "XLS extraction requires xlrd. Install a compatible xlrd version."
            ) from exc

        workbook = xlrd.open_workbook(str(path), on_demand=True)
        try:
            for worksheet in workbook.sheets():
                yield f"[Sheet: {worksheet.name}]"
                for row_index in range(worksheet.nrows):
                    values = [
                        str(value).strip()
                        for value in worksheet.row_values(row_index)
                        if value not in ("", None)
                    ]
                    if values:
                        yield " | ".join(values)
        finally:
            workbook.release_resources()
        return

    if ext == ".pptx":
        try:
            from pptx import Presentation
        except ImportError as exc:
            raise RuntimeError("PPTX extraction requires python-pptx.") from exc

        presentation = Presentation(str(path))
        for slide_number, slide in enumerate(presentation.slides, start=1):
            yield f"[Slide {slide_number}]"
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False):
                    value = shape.text.strip()
                    if value:
                        yield value
                if getattr(shape, "has_table", False):
                    for row in shape.table.rows:
                        values = [
                            cell.text.strip()
                            for cell in row.cells
                            if cell.text.strip()
                        ]
                        if values:
                            yield " | ".join(values)
        return


def iter_text_chunks(
    file_path: Path,
    chunk_words: int = DEFAULT_CHUNK_WORDS,
    overlap_words: int = DEFAULT_OVERLAP_WORDS,
) -> Iterator[str]:
    """Stream extracted text as overlapping chunks while keeping explicit tables readable.

    Ordinary text uses the existing word-based window. Explicit ``[Table N]``
    sections are chunked by complete rows, and their header is repeated in every
    table chunk. Row overlap is retained where it fits within the configured
    overlap budget.
    """
    if chunk_words < 1:
        raise ValueError("chunk_words must be greater than zero.")

    if overlap_words < 0 or overlap_words >= chunk_words:
        raise ValueError("overlap_words must be between zero and chunk_words - 1.")

    step = chunk_words - overlap_words
    buffer: list[tuple[str, bool]] = []

    def render_words(items: list[tuple[str, bool]]) -> str:
        output = ""
        for index, (word, _ends_line) in enumerate(items):
            if index:
                output += "\n" if items[index - 1][1] else " "
            output += word
        return output

    def ordinary_lines(lines: list[str]) -> Iterator[str]:
        nonlocal buffer
        for line in lines:
            words = line.split()
            if not words:
                continue
            buffer.extend((word, index == len(words) - 1)
                          for index, word in enumerate(words))
            while len(buffer) >= chunk_words:
                yield render_words(buffer[:chunk_words])
                buffer = buffer[step:]

    def flush_ordinary() -> Iterator[str]:
        nonlocal buffer
        if buffer:
            yield render_words(buffer)
            buffer = []

    def table_chunks(marker: str, header: str, rows: list[str]) -> Iterator[str]:
        """Yield row-aligned table chunks, repeating marker and header."""
        prefix = [marker, header]
        prefix_words = sum(len(line.split()) for line in prefix)
        current_rows: list[str] = []
        current_words = prefix_words

        for row in rows:
            row_words = len(row.split())
            if current_rows and current_words + row_words > chunk_words:
                yield "\n".join(prefix + current_rows)

                # Carry complete trailing rows into the next chunk, bounded by
                # the configured overlap. The table header is always repeated.
                overlap: list[str] = []
                overlap_count = 0
                for previous_row in reversed(current_rows):
                    count = len(previous_row.split())
                    if overlap_count + count > overlap_words:
                        break
                    overlap.insert(0, previous_row)
                    overlap_count += count

                current_rows = overlap
                current_words = prefix_words + overlap_count

            # A single unusually wide row is kept intact, even if it exceeds
            # the target chunk size; splitting cells would corrupt its meaning.
            current_rows.append(row)
            current_words += row_words

        if current_rows or not rows:
            yield "\n".join(prefix + current_rows)

    table_marker: str | None = None
    table_header: str | None = None
    table_rows: list[str] = []

    def finish_table() -> Iterator[str]:
        nonlocal table_marker, table_header, table_rows
        if table_marker is not None and table_header is not None:
            yield from table_chunks(table_marker, table_header, table_rows)
        table_marker = None
        table_header = None
        table_rows = []

    for block in _iter_blocks(Path(file_path)):
        for raw_line in block.splitlines():
            line = raw_line.strip()
            if not line:
                continue

            if re.fullmatch(r"\[Table(?:\s+\d+)?\]", line, flags=re.IGNORECASE):
                if table_marker is not None:
                    yield from finish_table()
                yield from flush_ordinary()
                table_marker = line
                table_header = None
                table_rows = []
                continue

            if table_marker is not None:
                if "|" in line:
                    if table_header is None:
                        table_header = line
                    else:
                        table_rows.append(line)
                    continue

                # A non-row line terminates the explicit table section.
                yield from finish_table()

            yield from ordinary_lines([line])

    yield from finish_table()
    yield from flush_ordinary()


def extract_text(file_path: Path) -> str:
    """
    Backwards-compatible full-text extractor.

    Prefer iter_text_chunks() for large files and background indexing.
    """
    return "\n\n".join(iter_text_chunks(Path(file_path)))


def _unique_matches(pattern: str, text: str, flags: int = re.IGNORECASE) -> list[str]:
    values = []
    seen = set()

    for match in re.finditer(pattern, text, flags):
        value = " ".join(match.group(1).strip().split())
        key = value.casefold()

        if value and key not in seen:
            seen.add(key)
            values.append(value)

    return values


def extract_metadata_candidates(
    text: str,
    *,
    filename: str | None = None,
) -> dict:
    """
    Identify possible government-document metadata from extracted text.

    These are search/indexing candidates, not verified official records.
    """
    sample = (text or "")[:METADATA_SAMPLE_LIMIT]
    lines = [line.strip() for line in sample.splitlines() if line.strip()]

    reference_pattern = (
        r"\b(?:Ref(?:erence)?(?:\s*(?:No\.?|Number))?\.?|File\s*(?:No\.?|Number)|"
        r"Letter\s*(?:No\.?|Number)|Diary\s*(?:No\.?|Number)|"
        r"Memo(?:randum)?\s*(?:No\.?|Number))\s*[:#\-]?\s*"
        r"([A-Z0-9][A-Z0-9./()_\-]{2,})"
    )

    date_patterns = (
        (
            r"\b((?:0?[1-9]|[12][0-9]|3[01])"
            r"[./\-](?:0?[1-9]|1[0-2])[./\-](?:19|20)?\d{2})\b"
        ),
        (
            r"\b((?:19|20)\d{2}[./\-](?:0?[1-9]|1[0-2])"
            r"[./\-](?:0?[1-9]|[12][0-9]|3[01]))\b"
        ),
        (
            r"\b((?:0?[1-9]|[12][0-9]|3[01])\s+"
            r"(?:January|February|March|April|May|June|July|August|"
            r"September|October|November|December)\s+(?:19|20)\d{2})\b"
        ),
    )

    references = _unique_matches(reference_pattern, sample)
    dates = []
    for pattern in date_patterns:
        dates.extend(_unique_matches(pattern, sample))

    dates = list(dict.fromkeys(dates))

    def labelled_values(labels: str) -> list[str]:
        pattern = (
            rf"^\s*(?:{labels})\s*[:\-]\s*(.{{2,250}})$"
        )
        return _unique_matches(pattern, "\n".join(lines), re.IGNORECASE | re.MULTILINE)

    subjects = labelled_values(
        r"Subject|Sub(?:ject)?|Regarding|à¤µà¤¿à¤·à¤¯"
    )
    senders = labelled_values(
        r"From|Sender|Issued\s+by|Issuing\s+Authority|Issuing\s+Office"
    )
    recipients = labelled_values(
        r"To|Recipient|Addressed\s+to"
    )
    originating_offices = labelled_values(
        r"Issuing\s+Office|Office|Department|Ministry|Directorate|Division|Branch"
    )

    # Capitalized multi-word phrases are surfaced as candidates only.
    # They may be people, places, institutions, titles, or sentence headings.
    name_source = re.sub(
        r"(?im)^\s*(?:Reference\s+Number|Ref(?:erence)?|File\s+Number|"
        r"Letter\s+Number|Diary\s+Number|Memo(?:randum)?|Date|Subject|"
        r"Sub(?:ject)?|From|Sender|Issued\s+by|Issuing\s+Authority|"
        r"Issuing\s+Office|To|Recipient|Office|Department|Ministry|"
        r"Directorate|Division|Branch)\s*[:#-].*$",
        "",
        sample,
    )
    name_candidates = _unique_matches(
        r"\b([A-Z][a-zA-Z.'â€™-]+"
        r"(?:\s+(?:[A-Z][a-zA-Z.'â€™-]+|of|for|and|the)){1,5})\b",
        name_source,
        re.MULTILINE,
    )

    # Frequent meaningful terms provide a lightweight keyword signal.
    tokens = re.findall(r"[A-Za-z][A-Za-z0-9'-]{2,}", sample.lower())
    terms = [
        word for word in tokens
        if word not in STOP_WORDS and not word.isdigit()
    ]
    important_terms = [
        word for word, _count in Counter(terms).most_common(40)
    ]

    return {
        "metadata_extraction_version": 1,
        "metadata_is_verified": False,
        "source_filename": filename,
        "reference_number_candidates": references[:30],
        "date_candidates": dates[:30],
        "subject_candidates": subjects[:20],
        "sender_or_issuing_authority_candidates": senders[:20],
        "recipient_candidates": recipients[:20],
        "originating_office_candidates": originating_offices[:20],
        "name_and_organization_candidates": name_candidates[:50],
        "important_term_candidates": important_terms,
        "sampled_characters": len(sample),
        "metadata_sample_truncated": len(text or "") > len(sample),
    }


def extract_document_metadata(file_path: Path) -> dict:
    """
    Extract metadata candidates from a bounded sample of document text.

    This avoids loading a large document fully into memory just to identify
    likely reference numbers, dates, offices, names, and search terms.
    """
    sample_parts: list[str] = []
    sampled = 0

    for block in _iter_blocks(Path(file_path)):
        remaining = METADATA_SAMPLE_LIMIT - sampled
        if remaining <= 0:
            break

        part = block[:remaining]
        sample_parts.append(part)
        sampled += len(part)

        if len(part) < len(block):
            break

    sample = "\n".join(sample_parts)
    metadata = extract_metadata_candidates(
        sample,
        filename=Path(file_path).name,
    )
    metadata["metadata_sample_truncated"] = sampled >= METADATA_SAMPLE_LIMIT
    return metadata


