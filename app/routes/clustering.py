import json
import sqlite3
from datetime import datetime, timezone
from typing import Literal, Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.database import db
from app.database.db import get_db, load_info, resolve_run_id
from app.services.feature_engineering import transform_and_scale
from app.services.model_training import params_of, run_single_experiment
from app.services.segmentation import build_profiles, name_segments

router = APIRouter()

DATASET_NAME = "UCI Online Retail"


def run_to_dict(row: sqlite3.Row, recommended_id, pipeline_created_at) -> dict:
    d = dict(row)
    d["parameters"] = json.loads(d.pop("parameters_json") or "{}")
    d["is_selected"] = bool(d["is_selected"])
    d["is_recommended"] = d["id"] == recommended_id
    # Runs made by run_pipeline.py share one timestamp; anything else is a custom experiment
    d["is_custom"] = d["created_at"] != pipeline_created_at
    return d


def load_rfm(conn: sqlite3.Connection) -> pd.DataFrame:
    """Rebuild the customer RFM table exactly as the pipeline saw it."""
    rfm = pd.read_sql_query(
        """SELECT customer_id,
                  recency AS Recency, frequency AS Frequency, monetary AS Monetary,
                  average_order_value AS AvgOrderValue, average_quantity AS AvgQuantity
           FROM customers ORDER BY customer_id""",
        conn,
        index_col="customer_id",
    )
    if rfm.empty:
        raise HTTPException(status_code=503, detail="No customer data. Run `python run_pipeline.py` first.")
    return rfm


@router.get("/runs")
def list_runs(conn: sqlite3.Connection = Depends(get_db)):
    """Every experiment with its metrics, for the Model Laboratory."""
    recommended = (load_info(conn, "selected_run") or {}).get("run_id")
    pipeline_created = load_info(conn, "created_at")
    rows = conn.execute("SELECT * FROM analysis_runs ORDER BY id").fetchall()
    return {
        "recommended_run_id": recommended,
        "selection_rules": load_info(conn, "selection_rules"),
        "runs": [run_to_dict(r, recommended, pipeline_created) for r in rows],
    }


@router.post("/runs/{run_id}/select")
def select_run(run_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """Make a run the one shown across the dashboard."""
    resolve_run_id(conn, run_id)
    db.mark_selected(conn, run_id)
    conn.commit()
    return {"selected_run_id": run_id}


class RunRequest(BaseModel):
    algorithm: Literal["kmeans", "agglomerative", "gmm"]
    k: int = Field(ge=2, le=12)
    n_init: Optional[int] = Field(None, ge=1, le=50)
    linkage: Optional[Literal["ward", "complete", "average", "single"]] = None
    covariance_type: Optional[Literal["full", "tied", "diag", "spherical"]] = None


@router.post("/run")
def run_experiment(req: RunRequest, conn: sqlite3.Connection = Depends(get_db)):
    """Fit one model on the stored customers, evaluate it and save it as a new
    run. An identical existing run is returned instead of creating a duplicate."""
    params = {}
    if req.algorithm == "kmeans" and req.n_init is not None:
        params["n_init"] = req.n_init
    if req.algorithm == "agglomerative" and req.linkage:
        params["linkage"] = req.linkage
    if req.algorithm == "gmm":
        if req.covariance_type:
            params["covariance_type"] = req.covariance_type
        if req.n_init is not None:
            params["n_init"] = req.n_init

    rfm = load_rfm(conn)
    scaled, _ = transform_and_scale(rfm)

    try:
        result = run_single_experiment(scaled, req.algorithm, req.k, params)
    except Exception as exc:  # e.g. a singular covariance in GMM
        raise HTTPException(
            status_code=422,
            detail=f"The model could not be fitted with these settings: {exc}",
        )

    params_json = json.dumps(params_of(result))
    existing = conn.execute(
        "SELECT id FROM analysis_runs WHERE algorithm = ? AND n_clusters = ? AND parameters_json = ?",
        (req.algorithm, req.k, params_json),
    ).fetchone()
    if existing:
        return {"run_id": existing["id"], "created": False}

    m = result["metrics"]
    run_id = db.insert_analysis_run(conn, {
        "dataset_name": DATASET_NAME,
        "algorithm": req.algorithm,
        "n_clusters": req.k,
        "parameters_json": params_json,
        "silhouette_score": m["silhouette"],
        "davies_bouldin_score": m["davies_bouldin"],
        "calinski_harabasz_score": m["calinski_harabasz"],
        "inertia": result.get("inertia"),
        "aic": result.get("aic"),
        "bic": result.get("bic"),
        "smallest_cluster_pct": m["smallest_cluster_pct"],
        "largest_cluster_pct": m["largest_cluster_pct"],
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })
    try:
        db.save_assignments(conn, run_id, rfm.index, result["labels"])
        db.save_profiles(conn, run_id, name_segments(build_profiles(rfm, result["labels"])))
        conn.commit()
    except Exception:
        for table in ("customer_segments", "segment_profiles"):
            conn.execute(f"DELETE FROM {table} WHERE analysis_run_id = ?", (run_id,))
        conn.execute("DELETE FROM analysis_runs WHERE id = ?", (run_id,))
        conn.commit()
        raise
    return {"run_id": run_id, "created": True}


@router.delete("/runs/{run_id}")
def delete_run(run_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """Delete a custom experiment. Runs created by the pipeline are protected."""
    resolve_run_id(conn, run_id)
    row = conn.execute(
        "SELECT created_at, is_selected FROM analysis_runs WHERE id = ?", (run_id,)
    ).fetchone()
    if row["created_at"] == load_info(conn, "created_at"):
        raise HTTPException(
            status_code=400,
            detail="Runs created by the pipeline cannot be deleted. Only custom experiments can be removed.",
        )
    if row["is_selected"]:
        recommended = (load_info(conn, "selected_run") or {}).get("run_id")
        if recommended:
            db.mark_selected(conn, recommended)
    for table in ("customer_segments", "segment_profiles"):
        conn.execute(f"DELETE FROM {table} WHERE analysis_run_id = ?", (run_id,))
    conn.execute("DELETE FROM analysis_runs WHERE id = ?", (run_id,))
    conn.commit()
    return {"deleted_run_id": run_id}


@router.get("/segments")
def segment_profiles(run_id: Optional[int] = None, conn: sqlite3.Connection = Depends(get_db)):
    run_id = resolve_run_id(conn, run_id)
    rows = conn.execute(
        """SELECT cluster_id, segment_name, description, customer_count,
                  customer_pct, average_recency, average_frequency,
                  average_monetary, median_monetary, average_order_value,
                  total_revenue, revenue_pct
           FROM segment_profiles WHERE analysis_run_id = ?
           ORDER BY revenue_pct DESC""",
        (run_id,),
    ).fetchall()
    return {"run_id": run_id, "segments": [dict(r) for r in rows]}


@router.get("/pca")
def pca_points(run_id: Optional[int] = None, conn: sqlite3.Connection = Depends(get_db)):
    """2-D PCA coordinates coloured by cluster. PCA is for display only."""
    run_id = resolve_run_id(conn, run_id)
    segments = [dict(r) for r in conn.execute(
        """SELECT cluster_id, segment_name FROM segment_profiles
           WHERE analysis_run_id = ? ORDER BY cluster_id""",
        (run_id,),
    )]
    points = [
        [r["pc1"], r["pc2"], r["cluster_id"]]
        for r in conn.execute(
            """SELECT c.pc1, c.pc2, cs.cluster_id
               FROM customer_segments cs
               JOIN customers c ON c.customer_id = cs.customer_id
               WHERE cs.analysis_run_id = ?""",
            (run_id,),
        )
    ]
    return {
        "run_id": run_id,
        "explained_variance_pct": load_info(conn, "pca_explained_variance_pct"),
        "segments": segments,
        "points": points,  # [pc1, pc2, cluster_id]
    }