import json
import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends

from app.database import db
from app.database.db import get_db, load_info, resolve_run_id

router = APIRouter()


def run_to_dict(row: sqlite3.Row, recommended_id) -> dict:
    d = dict(row)
    d["parameters"] = json.loads(d.pop("parameters_json") or "{}")
    d["is_selected"] = bool(d["is_selected"])
    d["is_recommended"] = d["id"] == recommended_id
    return d


@router.get("/runs")
def list_runs(conn: sqlite3.Connection = Depends(get_db)):
    """Every experiment with its metrics, for the Model Laboratory."""
    recommended = (load_info(conn, "selected_run") or {}).get("run_id")
    rows = conn.execute("SELECT * FROM analysis_runs ORDER BY id").fetchall()
    return {
        "recommended_run_id": recommended,
        "selection_rules": load_info(conn, "selection_rules"),
        "runs": [run_to_dict(r, recommended) for r in rows],
    }


@router.post("/runs/{run_id}/select")
def select_run(run_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """Make a run the one shown across the dashboard."""
    resolve_run_id(conn, run_id)
    db.mark_selected(conn, run_id)
    conn.commit()
    return {"selected_run_id": run_id}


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