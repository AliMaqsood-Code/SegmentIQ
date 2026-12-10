import csv
import io
import sqlite3
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.database.db import get_db, resolve_run_id

router = APIRouter()

FROM_CLAUSE = """
FROM customer_segments cs
JOIN customers c ON c.customer_id = cs.customer_id
JOIN segment_profiles sp
  ON sp.analysis_run_id = cs.analysis_run_id AND sp.cluster_id = cs.cluster_id
WHERE cs.analysis_run_id = ?
"""

SELECT_COLUMNS = """
SELECT c.customer_id, sp.segment_name, cs.cluster_id,
       c.recency, c.frequency, c.monetary, c.average_order_value
"""

# Whitelist: user input never reaches the SQL text, only these constants do.
SORT_COLUMNS = {
    "customer_id": "c.customer_id",
    "recency": "c.recency",
    "frequency": "c.frequency",
    "monetary": "c.monetary",
    "average_order_value": "c.average_order_value",
}
SortKey = Literal["customer_id", "recency", "frequency", "monetary", "average_order_value"]
SortOrder = Literal["asc", "desc"]
SEARCH_PATTERN = r"^\d{1,6}$"


def build_filters(run_id: int, segment: Optional[str], search: Optional[str]):
    sql, params = FROM_CLAUSE, [run_id]
    if segment:
        sql += " AND sp.segment_name = ?"
        params.append(segment)
    if search:
        sql += " AND CAST(c.customer_id AS TEXT) LIKE ?"
        params.append(f"{search}%")
    return sql, params


def order_clause(sort: str, order: str) -> str:
    # customer_id as a tie-breaker keeps pagination stable
    return f" ORDER BY {SORT_COLUMNS[sort]} {order.upper()}, c.customer_id ASC"


@router.get("")
def list_customers(
    run_id: Optional[int] = None,
    segment: Optional[str] = None,
    search: Optional[str] = Query(None, pattern=SEARCH_PATTERN),
    sort: SortKey = "monetary",
    order: SortOrder = "desc",
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    conn: sqlite3.Connection = Depends(get_db),
):
    run_id = resolve_run_id(conn, run_id)
    sql, params = build_filters(run_id, segment, search)

    total = conn.execute("SELECT COUNT(*) " + sql, params).fetchone()[0]
    rows = conn.execute(
        SELECT_COLUMNS + sql + order_clause(sort, order) + " LIMIT ? OFFSET ?",
        params + [limit, offset],
    ).fetchall()
    return {
        "run_id": run_id,
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [dict(r) for r in rows],
    }


@router.get("/export.csv")
def export_csv(
    run_id: Optional[int] = None,
    segment: Optional[str] = None,
    search: Optional[str] = Query(None, pattern=SEARCH_PATTERN),
    sort: SortKey = "monetary",
    order: SortOrder = "desc",
    conn: sqlite3.Connection = Depends(get_db),
):
    """Download the currently filtered customers as CSV."""
    run_id = resolve_run_id(conn, run_id)
    sql, params = build_filters(run_id, segment, search)
    rows = conn.execute(
        SELECT_COLUMNS + sql + order_clause(sort, order), params
    ).fetchall()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "customer_id", "segment", "cluster_id", "recency_days",
        "frequency_orders", "monetary_value", "average_order_value",
    ])
    for r in rows:
        writer.writerow(list(r))

    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="segmentiq_customers.csv"'},
    )


@router.get("/{customer_id}")
def get_customer(
    customer_id: int,
    run_id: Optional[int] = None,
    conn: sqlite3.Connection = Depends(get_db),
):
    run_id = resolve_run_id(conn, run_id)
    row = conn.execute(
        SELECT_COLUMNS + FROM_CLAUSE + " AND c.customer_id = ?",
        (run_id, customer_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    return dict(row)