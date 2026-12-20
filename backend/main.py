"""Datum CAD — OpenCASCADE B-Rep Backend Service."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

import cadquery as cq
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from api import assemblies, drawings, io_routes, materials, parts, sketches, standard_parts


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Pre-warm the OpenCASCADE B-Rep kernel with the default machined bracket
    parts.get_or_build_demo_part()
    yield


app = FastAPI(
    title="Datum CAD Kernel Service",
    description="OpenCASCADE (CadQuery / OCP) parametric B-Rep CAD geometry engine.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(parts.router)
app.include_router(sketches.router)
app.include_router(materials.router)
app.include_router(assemblies.router)
app.include_router(drawings.router)
app.include_router(io_routes.router)
app.include_router(standard_parts.router)


@app.get("/api/health")
def health_check() -> dict:
    return {
        "status": "ok",
        "engine": "OpenCASCADE (OCP + CadQuery)",
        "cadquery_version": getattr(cq, "__version__", "unknown"),
        "stage": 8,
        "build": "stage8-60fps",
    }


# Serve production frontend bundle if built into ../frontend/dist
_frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=str(_frontend_dist), html=True), name="frontend")
