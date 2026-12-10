import json
import sqlite3
from pathlib import Path
from typing import Optional
from fastapi import HTTPException
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DB_PATH = PROJECT_ROOT / "data" / "segmentiq.db"

SCHEMA = """
DROP TABLE IF EXISTS segment_profiles;
DROP TABLE IF EXISTS customer_segments;
DROP TABLE IF EXISTS analysis_runs;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS pipeline_info;

CREATE TABLE pipeline_info (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE customers (
    customer_id         INTEGER PRIMARY KEY,
    recency             INTEGER NOT NULL,
    frequency           INTEGER NOT NULL,
    monetary            REAL    NOT NULL,
    average_order_value REAL,
    average_quantity    REAL,
    pc1                 REAL,
    pc2                 REAL
);

CREATE TABLE analysis_runs (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_name             TEXT    NOT NULL,
    algorithm                TEXT    NOT NULL,
    n_clusters               INTEGER NOT NULL,
    parameters_json          TEXT,
    silhouette_score         REAL,
    davies_bouldin_score     REAL,
    calinski_harabasz_score  REAL,
    inertia                  REAL,
    aic                      REAL,
    bic                      REAL,
    smallest_cluster_pct     REAL,
    largest_cluster_pct      REAL,
    created_at               TEXT    NOT NULL,
    is_selected              INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE customer_segments (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    analysis_run_id  INTEGER NOT NULL REFERENCES analysis_runs(id),
    customer_id      INTEGER NOT NULL REFERENCES customers(customer_id),
    cluster_id       INTEGER NOT NULL
);
CREATE INDEX idx_cs_run_cluster  ON customer_segments(analysis_run_id, cluster_id);
CREATE INDEX idx_cs_run_customer ON customer_segments(analysis_run_id, customer_id);

CREATE TABLE segment_profiles (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    analysis_run_id      INTEGER NOT NULL REFERENCES analysis_runs(id),
    cluster_id           INTEGER NOT NULL,
    segment_name         TEXT    NOT NULL,
    description          TEXT,
    customer_count       INTEGER,
    customer_pct         REAL,
    average_recency      REAL,
    average_frequency    REAL,
    average_monetary     REAL,
    median_monetary      REAL,
    average_order_value  REAL,
    total_revenue        REAL,
    revenue_pct          REAL
);
CREATE INDEX idx_sp_run ON segment_profiles(analysis_run_id);
"""


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    """(Re)create all tables. The pipeline is the only writer, so every
    run rebuilds the database from scratch."""
    conn.executescript(SCHEMA)
    conn.commit()


def save_info(conn: sqlite3.Connection, key: str, value) -> None:
    conn.execute(
        "INSERT OR REPLACE INTO pipeline_info (key, value) VALUES (?, ?)",
        (key, json.dumps(value, default=str)),
    )


def save_customers(conn: sqlite3.Connection, customers_df: pd.DataFrame) -> None:
    customers_df.to_sql("customers", conn, if_exists="append", index=False)


def insert_analysis_run(conn: sqlite3.Connection, run: dict) -> int:
    cur = conn.execute(
        """
        INSERT INTO analysis_runs (
            dataset_name, algorithm, n_clusters, parameters_json,
            silhouette_score, davies_bouldin_score, calinski_harabasz_score,
            inertia, aic, bic, smallest_cluster_pct, largest_cluster_pct,
            created_at, is_selected
        ) VALUES (
            :dataset_name, :algorithm, :n_clusters, :parameters_json,
            :silhouette_score, :davies_bouldin_score, :calinski_harabasz_score,
            :inertia, :aic, :bic, :smallest_cluster_pct, :largest_cluster_pct,
            :created_at, 0
        )
        """,
        run,
    )
    return cur.lastrowid


def save_assignments(conn, run_id: int, customer_ids, labels) -> None:
    df = pd.DataFrame(
        {
            "analysis_run_id": run_id,
            "customer_id": [int(c) for c in customer_ids],
            "cluster_id": [int(l) for l in labels],
        }
    )
    df.to_sql("customer_segments", conn, if_exists="append", index=False, chunksize=5000)


def save_profiles(conn, run_id: int, profiles_df: pd.DataFrame) -> None:
    cols = [
        "cluster_id", "segment_name", "description", "customer_count",
        "customer_pct", "average_recency", "average_frequency",
        "average_monetary", "median_monetary", "average_order_value",
        "total_revenue", "revenue_pct",
    ]
    out = profiles_df[cols].copy()
    out.insert(0, "analysis_run_id", run_id)
    out.to_sql("segment_profiles", conn, if_exists="append", index=False)


def mark_selected(conn: sqlite3.Connection, run_id: int) -> None:
    conn.execute("UPDATE analysis_runs SET is_selected = 0")
    conn.execute("UPDATE analysis_runs SET is_selected = 1 WHERE id = ?", (run_id,))

def get_db():
    """FastAPI dependency: one connection per request."""
    if not DB_PATH.exists():
        raise HTTPException(
            status_code=503,
            detail="Database not found. Run `python run_pipeline.py` first.",
        )
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


def resolve_run_id(conn: sqlite3.Connection, run_id: Optional[int] = None) -> int:
    """Use the given run, or the currently selected one when omitted."""
    if run_id is None:
        row = conn.execute(
            "SELECT id FROM analysis_runs WHERE is_selected = 1"
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id FROM analysis_runs WHERE id = ?", (run_id,)
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Analysis run not found.")
    return row["id"]


def load_info(conn: sqlite3.Connection, key: str):
    row = conn.execute(
        "SELECT value FROM pipeline_info WHERE key = ?", (key,)
    ).fetchone()
    return json.loads(row["value"]) if row else None