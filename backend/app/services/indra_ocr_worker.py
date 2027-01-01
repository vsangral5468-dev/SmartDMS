"""Isolated Indra Tiny OCR worker for SmartDMS.

Input: PNG bytes on stdin.
Output: one JSON payload line prefixed with SMARTDMS_INDRA_RESULT=.
Indra dependencies stay outside the main SmartDMS backend environment.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
from pathlib import Path

MARKER = "SMARTDMS_INDRA_RESULT="


def _page_markdown(page) -> str:
    value = getattr(page, "markdown", None)
    if callable(value):
        value = value()
    if value is None:
        value = getattr(page, "text", "")
        if callable(value):
            value = value()
    return str(value or "").strip()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()

    image_bytes = sys.stdin.buffer.read()
    if not image_bytes:
        raise ValueError("Indra worker received no image bytes.")

    model_dir = Path(args.model_dir).expanduser().resolve()
    if not model_dir.is_dir():
        raise FileNotFoundError(f"Indra model directory does not exist: {model_dir}")

    # Import only inside the isolated worker process.
    import indra_ocr

    converter = indra_ocr.load(
        path=str(model_dir),
        threads=max(1, args.threads),
        variant="tiny",
    )

    with tempfile.TemporaryDirectory(prefix="smartdms_indra_") as temp_dir:
        image_path = Path(temp_dir) / "input.png"
        image_path.write_bytes(image_bytes)
        pages = converter.convert(str(image_path))
        page_texts = []
        line_confidences = []

        for item in pages:
            page = item[1] if isinstance(item, tuple) and len(item) >= 2 else item
            text = _page_markdown(page)
            if text:
                page_texts.append(text)

            # Indra exposes recognition confidence on each Page.lines item.
            # Values are normalized to 0..1 in the installed Indra Tiny API.
            for line in (getattr(page, "lines", None) or []):
                value = getattr(line, "conf", None)
                if isinstance(value, (int, float)) and math.isfinite(value):
                    if 0.0 <= float(value) <= 1.0:
                        line_confidences.append(float(value) * 100.0)
                    elif 0.0 <= float(value) <= 100.0:
                        line_confidences.append(float(value))

    text = "\\n\\n".join(page_texts)
    confidence = (
        round(sum(line_confidences) / len(line_confidences), 2)
        if line_confidences else None
    )
    payload = {
        "text": text,
        "confidence": confidence,
        "confidence_method": "mean_line_confidence" if confidence is not None else None,
        "confidence_line_count": len(line_confidences),
    }
    print(MARKER + json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"Indra OCR worker failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise SystemExit(1)
