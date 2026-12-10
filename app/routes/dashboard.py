import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends

from app.database.db import get_db, load_info, resolve_run_id

router = APIRouter()


@router.get("/overview")
def overview(run_id: Optional[int] = None, conn: sqlite3.Connection = Depends(get_db)):
    """KPIs plus customer and revenue distribution by segment."""
    run_id = resolve_run_id(conn, run_id)

    run = dict(conn.execute(
        """SELECT id, algorithm, n_clusters, silhouette_score,
                  davies_bouldin_score, calinski_harabasz_score, is_selected
           FROM analysis_runs WHERE id = ?""",
        (run_id,),
    ).fetchone())

    summary = load_info(conn, "summary")
    segments = [dict(r) for r in conn.execute(
        """SELECT cluster_id, segment_name, customer_count, customer_pct,
                  total_revenue, revenue_pct, average_monetary
           FROM segment_profiles WHERE analysis_run_id = ?
           ORDER BY revenue_pct DESC""",
        (run_id,),
    )]

    return {
        "run": run,
        "kpis": {
            "customers_analysed": summary["customers"],
            "total_revenue": summary["total_revenue"],
            "average_customer_spend": summary["average_customer_spend"],
            "segments_generated": run["n_clusters"],
        },
        "segments": segments,
    }