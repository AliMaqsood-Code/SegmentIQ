import sqlite3

from fastapi import APIRouter, Depends

from app.database.db import get_db, load_info

router = APIRouter()


@router.get("/info")
def dataset_info(conn: sqlite3.Connection = Depends(get_db)):
    """Dataset, preprocessing and pipeline details (all read from real runs)."""
    keys = [
        "dataset", "cleaning_report", "snapshot_date", "summary",
        "model_features", "random_state", "selection_rules",
        "pca_explained_variance_pct", "selected_run", "created_at",
    ]
    return {k: load_info(conn, k) for k in keys}