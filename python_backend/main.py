import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from python_backend.detector import HelmetViolationDetector

app = FastAPI(
    title="AI-Based Helmet and Safety Violation Detection API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

detector = HelmetViolationDetector()


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "yolo_loaded": detector.model is not None,
        "ocr_loaded": detector.ocr_reader is not None,
    }


@app.post("/detect/image")
async def detect_image(file: UploadFile = File(...), conf: float = 0.45):
    contents = await file.read()
    arr = np.frombuffer(contents, np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file.")

    try:
        result = detector.detect_image(frame, conf_threshold=conf)
        return result
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
