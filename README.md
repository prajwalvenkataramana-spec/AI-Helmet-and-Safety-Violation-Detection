# AI-Based Helmet and Safety Violation Detection System

Full-stack intelligent traffic monitoring platform for automated helmet compliance detection, triple-riding detection, Automatic Number Plate Recognition (ANPR), violation case management, dynamic analytics, and Gemini-assisted safety reporting.

## Architecture Overview

1. **Frontend (React 19 + TypeScript + Tailwind CSS + Recharts)**
   - **Computer Vision Engine (`src/lib/visionPipeline.ts`)**: Runs TensorFlow.js (`@tensorflow-models/coco-ssd` MobileNetV2-SSD) for motorcycle & person detection, strict rider-to-motorcycle spatial geometry association (excluding non-rider pedestrians), pixel-level head-ROI helmet vs. no-helmet classification with blur/low-light uncertainty gating, multi-frame IoU video tracking, and `tesseract.js` OCR for ANPR. Supports loading custom `.onnx` YOLOv8 helmet weights via `onnxruntime-web`.
   - **Pages Included**: Login / Registration / Password Recovery, Main Dashboard, AI Helmet Detection (Image + 4 Reference Surveillance Frames), Video Analysis, Live Camera Monitoring, Violation Records, Number Plate Recognition (ANPR), Analytics & Statistics, AI Report Generation (PDF & CSV export), User Management (Admin), and System Configuration.

2. **Backend API & Persistent Storage (`server.ts` + `server/db.ts` + `server/gemini.ts`)**
   - Express server serving REST endpoints (`/api/*`) and Vite/static assets on port `3000`.
   - Built-in SQLite database (`./data/traffic_safety.db`) with parameterized queries, `scrypt` password hashing, Bearer session authentication, role-based access control (`admin`, `officer`, `analyst`), and confined evidence image storage (`./data/evidence/`).
   - Server-side Gemini API integration (`@google/genai`, `gemini-4-hydrogen`) for grounded detection briefings and executive safety reports.

3. **Optional Python FastAPI / YOLOv8 Inference Microservice (`python_backend/`)**
   - Included for GPU/server deployments requiring Ultralytics YOLOv8 (`ultralytics`), OpenCV (`opencv-python`), and EasyOCR (`easyocr`).

## Quick Start (Web + Node.js Runtime)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (copy `.env.example` to `.env`):
   - `GEMINI_API_KEY`: Required for Gemini AI violation explanations and report generation.
   - `ADMIN_BOOTSTRAP_PASSCODE`: Optional passcode required on first-run admin setup.
   - `DATABASE_URL`: Optional PostgreSQL connection string when deploying with PostgreSQL.
3. Run development server:
   ```bash
   npm run dev
   ```
4. Build and run production server:
   ```bash
   npm run build
   npm start
   ```
5. Open the application and complete the **Initialize System Administrator** screen on first launch.

## Optional Python FastAPI + YOLOv8 + EasyOCR Setup

For dedicated GPU inference using YOLOv8 and EasyOCR:

1. Create and activate a Python 3.10+ virtual environment:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r python_backend/requirements.txt
   ```
2. Place a trained helmet detection weights file (`helmet_yolov8.pt` with classes `helmet`, `no_helmet`, `motorcycle`, `number_plate`) in `python_backend/models/`, or use `yolov8n.pt` for vehicle/person detection.
3. Start the FastAPI inference service:
   ```bash
   uvicorn python_backend.main:app --host 0.0.0.0 --port 8000
   ```
4. In the web UI under **System Configuration**, switch the pipeline to **External Python FastAPI** and set the endpoint URL to `http://localhost:8000`.
