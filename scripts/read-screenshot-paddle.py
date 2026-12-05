"""Run PaddleOCR locally and emit the positioned text Pocket Ledger expects."""

import contextlib
import json
import os
from pathlib import Path
import sys


def recognize():
    os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(Path(__file__).resolve().parents[1] / ".ocr-models"))
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", "24000000")

    import cv2
    import numpy as np
    from paddleocr import PaddleOCR

    engine = PaddleOCR(
        lang="en",
        ocr_version="PP-OCRv5",
        device="cpu",
        cpu_threads=4,
        enable_mkldnn=False,
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
    )
    scale_x = scale_y = 1
    if sys.argv[1:] == ["--warmup"]:
        image = np.full((96, 480, 3), 255, dtype=np.uint8)
        cv2.putText(image, "Pocket Ledger 225.00", (10, 60), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 0, 0), 2)
    else:
        image = cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Unreadable screenshot")
        height, width = image.shape[:2]
        scale = min(2, max(1, 1400 / width), 3200 / max(height, width))
        if scale != 1:
            interpolation = cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA
            size = (max(1, round(width * scale)), max(1, round(height * scale)))
            image = cv2.resize(image, size, interpolation=interpolation)
            scale_x, scale_y = size[0] / width, size[1] / height

    words = []
    for result in engine.predict(image):
        for text, box, score in zip(result["rec_texts"], result["rec_boxes"], result["rec_scores"], strict=True):
            left, top, right, bottom = map(int, box)
            if text.strip() and bottom > top:
                words.append({
                    "text": text.strip(), "x": left / scale_x, "y": top / scale_y,
                    "width": (right - left) / scale_x, "height": (bottom - top) / scale_y,
                    "score": float(score),
                })
    return words


if __name__ == "__main__":
    # Keep model setup and inference logs out of the JSON response.
    with contextlib.redirect_stdout(sys.stderr):
        words = recognize()
    print(json.dumps(words))
