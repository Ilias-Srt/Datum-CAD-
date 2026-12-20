# Datum CAD

**Datum CAD** is a modular, desktop-grade parametric 3D CAD suite inspired by Autodesk Inventor (Parts, Assemblies, Drawings) with modern workflow ergonomics from Onshape and Shapr3D.

> **Core Engineering Architecture:**  
> All 3D solid geometry, B-Rep topology, analytical surface/curve metadata, mass properties, STEP/IGES/STL/DXF export, and 2D drawing projections are computed in the Python backend using real **OpenCASCADE** (`cadquery` + direct `OCP` bindings). Three.js is strictly a high-precision viewport and analytical picking client.

---

## Project Structure

```text
Datum CAD/
├── backend/
│   ├── requirements.txt        # FastAPI, Uvicorn, Pydantic, CadQuery (OCCT), NumPy, SciPy, ezdxf, ReportLab
│   ├── main.py                 # FastAPI app, CORS, lifespan pre-warm, static dist mount
│   ├── models/
│   │   └── geometry.py         # Pydantic B-Rep tessellation & analytical metadata schemas
│   ├── kernel/
│   │   ├── tessellator.py      # Direct OCP BRepMesh_IncrementalMesh + analytical Face/Edge/Vertex extractor
│   │   └── demo_part.py        # Parametric 6061-T6 machined aluminum bracket (fillets, CSK holes, chamfered boss)
│   └── api/
│       ├── parts.py            # /api/parts/demo, /api/parts/demo/rebuild, /api/parts/demo/reset
│       ├── assemblies.py       # Assembly constraint & BOM routes (Stage 3)
│       ├── drawings.py         # HLR 2D projection drawing routes (Stage 4)
│       └── io_routes.py        # STEP / IGES / STL / DXF / PDF I/O routes (Stage 5)
└── frontend/
    ├── src/
    │   ├── api/                # Typed backend client & ISO/ANSI unit formatters
    │   ├── state/              # Zustand CAD studio state store
    │   ├── viewport/           # Three.js CadViewport, 26-zone interactive ViewCube, AxisTriad
    │   ├── components/
    │   │   ├── ribbon/         # TopBar mode switcher & contextual Inventor-style RibbonToolbar
    │   │   ├── browser/        # Collapsible ModelBrowser (Origin, Solid Bodies, Materials, Features)
    │   │   ├── inspector/      # Analytical Face/Edge Inspector, Pair Measurements & fx ParametersDialog
    │   │   └── StatusBar.tsx   # Live 3D coords, selection filter, units, OCCT health badge
    │   └── modes/
    │       ├── part/           # Part Studio workspace
    │       ├── assembly/       # Assembly Studio workspace
    │       └── drawing/        # 2D Engineering Drawing Sheet workspace
```

---

## `dev_setup`

### Prerequisites
- **Python**: **Python 3.11 or 3.12 is recommended** for reliable pre-built `cadquery-ocp` binary wheels on Windows/macOS/Linux (newer versions such as Python 3.14 also work if official `cp314` binary wheels are published for your platform).
- **Node.js**: **v20+ LTS** (with `npm`).

### 1. Backend Setup (OpenCASCADE + FastAPI)
```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Start the OpenCASCADE kernel service on `http://127.0.0.1:8000`:
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Quick API verification:
- `GET http://127.0.0.1:8000/api/health`
- `GET http://127.0.0.1:8000/api/parts/demo`

### 2. Frontend Setup (Vite + React + TypeScript + Three.js)
```powershell
cd frontend
npm install
npm run dev
```
*(On Windows PowerShell with Restricted script execution policy, use `npm.cmd install` and `npm.cmd run dev`.)*

Open **http://localhost:5173** in your browser. Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

### 3. Production Build (Optional Single-Server Mode)
```powershell
cd frontend
npm run build
```
Once `frontend/dist` is built, FastAPI (`backend/main.py`) automatically serves the compiled studio UI directly at `http://127.0.0.1:8000`.

---

## Viewport Navigation & Controls

| Action | Control |
| --- | --- |
| **Select Face / Edge / Origin** | Left Click |
| **Multi-Select & Pair Measure** | `Shift` + Left Click |
| **Orbit Camera** | Middle Drag, Right Drag, or `Alt` + Left Drag |
| **Pan Camera** | `Shift` + Middle Drag, `Shift` + Right Drag, or Middle+Right Drag |
| **Zoom to Cursor** | Mouse Wheel |
| **Fit All** | `F` key or ViewCube Fit button |
| **Home Isometric View** | `Home` key or ViewCube Home icon |
| **Clear Selection** | `Esc` key or click empty viewport |
