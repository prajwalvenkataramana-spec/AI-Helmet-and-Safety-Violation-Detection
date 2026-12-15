import os
import re
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np

try:
    from ultralytics import YOLO
except ImportError:
    YOLO = None

try:
    import easyocr
except ImportError:
    easyocr = None


class HelmetViolationDetector:
    """YOLOv8 + OpenCV + EasyOCR inference pipeline for helmet, triple-riding, and ANPR detection."""

    def __init__(self, model_path: str = "python_backend/models/helmet_yolov8.pt") -> None:
        self.model_path = model_path
        self.model = None
        if YOLO is not None and os.path.exists(model_path):
            self.model = YOLO(model_path)
        elif YOLO is not None:
            self.model = YOLO("yolov8n.pt")

        self.ocr_reader = easyocr.Reader(["en"], gpu=False) if easyocr is not None else None

    @staticmethod
    def assess_quality(frame: np.ndarray) -> Dict[str, Any]:
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        mean_lum = float(np.mean(gray))
        lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        is_low_light = mean_lum < 52.0
        is_blurry = lap_var < 55.0
        return {
            "meanLuminance": round(mean_lum, 1),
            "sharpnessVariance": round(lap_var, 1),
            "isLowLight": is_low_light,
            "isBlurry": is_blurry,
        }

    @staticmethod
    def _clean_plate(text: str) -> str:
        cleaned = re.sub(r"[^A-Z0-9]", "", text.upper())
        if len(cleaned) >= 4 and re.search(r"[A-Z]", cleaned) and re.search(r"[0-9]", cleaned):
            return cleaned
        return ""

    def extract_plate(self, frame: np.ndarray, moto_box: Tuple[int, int, int, int], ocr_threshold: float = 0.55) -> Tuple[str, float]:
        if self.ocr_reader is None:
            return "Number Plate Not Recognized", 0.0
        x1, y1, x2, y2 = moto_box
        h = max(1, y2 - y1)
        w = max(1, x2 - x1)
        ry1 = max(0, int(y1 + h * 0.48))
        ry2 = min(frame.shape[0], int(y1 + h * 0.92))
        rx1 = max(0, int(x1 + w * 0.12))
        rx2 = min(frame.shape[1], int(x1 + w * 0.88))
        crop = frame[ry1:ry2, rx1:rx2]
        if crop.size == 0:
            return "Number Plate Not Recognized", 0.0

        results = self.ocr_reader.readtext(crop)
        best_plate = ""
        best_conf = 0.0
        for _, text, conf in results:
            candidate = self._clean_plate(text)
            if candidate and float(conf) > best_conf:
                best_plate = candidate
                best_conf = float(conf)

        if best_plate and best_conf >= ocr_threshold:
            return best_plate, round(best_conf * 100.0, 1)
        return "Number Plate Not Recognized", round(best_conf * 100.0, 1)

    def detect_image(self, frame: np.ndarray, conf_threshold: float = 0.45) -> Dict[str, Any]:
        if self.model is None:
            raise RuntimeError("Ultralytics YOLO model is not initialized.")

        quality = self.assess_quality(frame)
        results = self.model.predict(frame, conf=conf_threshold, verbose=False)
        detections: List[Dict[str, Any]] = []
        for r in results:
            for box in r.boxes:
                cls_id = int(box.cls[0])
                label = r.names[cls_id]
                conf = float(box.conf[0])
                x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].tolist()]
                detections.append({
                    "label": label,
                    "confidence": round(conf * 100.0, 1),
                    "bbox": {"x": x1, "y": y1, "width": x2 - x1, "height": y2 - y1},
                })
        return {"quality": quality, "raw_detections": detections}
