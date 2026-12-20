"""Stage 6: 2D Technical Drawings Studio REST API (OpenCASCADE HLRBRep, Section, Detail, Annotations)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from kernel.drawing_engine import drawing_engine
from models.drawing import (
    CreateBalloonRequest,
    CreateBaseViewRequest,
    CreateCenterRequest,
    CreateDetailViewRequest,
    CreateDimensionRequest,
    CreateNoteRequest,
    CreateProjectedViewRequest,
    CreateSectionViewRequest,
    CreateSheetRequest,
    DrawingDocumentResponse,
    UpdateDimensionRequest,
    UpdateNoteRequest,
    UpdateSheetRequest,
    UpdateViewRequest,
)

router = APIRouter(prefix="/api/drawings", tags=["Drawings"])


@router.get("/status")
def drawing_status() -> dict:
    return {
        "module": "drawings",
        "ready": True,
        "stage": 6,
        "capabilities": [
            "hlr_orthographic_views",
            "section_view_with_per_part_hatching",
            "detail_view_circular_clip",
            "iso_din_ansi_sheets_and_title_block",
            "associative_dimensions_and_tolerances",
            "assembly_bom_table_and_balloons",
        ],
    }


@router.get("/active", response_model=DrawingDocumentResponse)
def get_active_drawing() -> DrawingDocumentResponse:
    try:
        return drawing_engine.get_document()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Drawing generation error: {exc}") from exc


@router.post("/reset", response_model=DrawingDocumentResponse)
def reset_drawing() -> DrawingDocumentResponse:
    try:
        return drawing_engine.reset()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/update-views", response_model=DrawingDocumentResponse)
def update_all_views() -> DrawingDocumentResponse:
    try:
        return drawing_engine.update_all_views()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"View update failed: {exc}") from exc


# --- Sheets ---

@router.post("/sheets", response_model=DrawingDocumentResponse)
def create_sheet(req: CreateSheetRequest) -> DrawingDocumentResponse:
    return drawing_engine.add_sheet(req)


@router.put("/sheets/{sheet_id}", response_model=DrawingDocumentResponse)
def update_sheet(sheet_id: str, req: UpdateSheetRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.update_sheet(sheet_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}", response_model=DrawingDocumentResponse)
def delete_sheet(sheet_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_sheet(sheet_id)
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# --- Views ---

@router.post("/sheets/{sheet_id}/views/base", response_model=DrawingDocumentResponse)
def create_base_view(sheet_id: str, req: CreateBaseViewRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_base_view(sheet_id, req)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/views/projected", response_model=DrawingDocumentResponse)
def create_projected_view(sheet_id: str, req: CreateProjectedViewRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_projected_view(sheet_id, req)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/views/section", response_model=DrawingDocumentResponse)
def create_section_view(sheet_id: str, req: CreateSectionViewRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_section_view(sheet_id, req)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/views/detail", response_model=DrawingDocumentResponse)
def create_detail_view(sheet_id: str, req: CreateDetailViewRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_detail_view(sheet_id, req)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/sheets/{sheet_id}/views/{view_id}", response_model=DrawingDocumentResponse)
def update_view(sheet_id: str, view_id: str, req: UpdateViewRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.update_view(sheet_id, view_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}/views/{view_id}", response_model=DrawingDocumentResponse)
def delete_view(sheet_id: str, view_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_view(sheet_id, view_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Dimensions & Annotations ---

@router.post("/sheets/{sheet_id}/dimensions", response_model=DrawingDocumentResponse)
def create_dimension(sheet_id: str, req: CreateDimensionRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_dimension(sheet_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/sheets/{sheet_id}/dimensions/{dim_id}", response_model=DrawingDocumentResponse)
def update_dimension(sheet_id: str, dim_id: str, req: UpdateDimensionRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.update_dimension(sheet_id, dim_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}/dimensions/{dim_id}", response_model=DrawingDocumentResponse)
def delete_dimension(sheet_id: str, dim_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_dimension(sheet_id, dim_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/centers", response_model=DrawingDocumentResponse)
def create_center(sheet_id: str, req: CreateCenterRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_center(sheet_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}/centers/{center_id}", response_model=DrawingDocumentResponse)
def delete_center(sheet_id: str, center_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_center(sheet_id, center_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/notes", response_model=DrawingDocumentResponse)
def create_note(sheet_id: str, req: CreateNoteRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_note(sheet_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/sheets/{sheet_id}/notes/{note_id}", response_model=DrawingDocumentResponse)
def update_note(sheet_id: str, note_id: str, req: UpdateNoteRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.update_note(sheet_id, note_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}/notes/{note_id}", response_model=DrawingDocumentResponse)
def delete_note(sheet_id: str, note_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_note(sheet_id, note_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/sheets/{sheet_id}/balloons", response_model=DrawingDocumentResponse)
def create_balloon(sheet_id: str, req: CreateBalloonRequest) -> DrawingDocumentResponse:
    try:
        return drawing_engine.add_balloon(sheet_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/sheets/{sheet_id}/balloons/{balloon_id}", response_model=DrawingDocumentResponse)
def delete_balloon(sheet_id: str, balloon_id: str) -> DrawingDocumentResponse:
    try:
        return drawing_engine.delete_balloon(sheet_id, balloon_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
