"""Run the full SegmentIQ ML pipeline and save results to SQLite + Joblib.

Usage:  python run_pipeline.py
"""
import time
from datetime import datetime, timezone

import joblib

from app.database import db
from app.services.evaluation import results_to_dataframe
from app.services.feature_engineering import MODEL_FEATURES, build_rfm, transform_and_scale
# from app.services.model_training import RANDOM_STATE, run_all_experiments
from app.services.model_training import RANDOM_STATE, params_of, run_all_experiments
from app.services.preprocessing import PROJECT_ROOT, clean_transactions, load_raw_data
from app.services.segmentation import (
    build_profiles, compute_pca, name_segments, select_best_run,
)

DATASET_NAME = "UCI Online Retail"
SELECTION_RULES = {"min_k": 4, "max_k": 6, "min_cluster_pct": 5.0}

# PARAM_KEYS = {
#     "kmeans": ["n_clusters", "n_init", "random_state"],
#     "agglomerative": ["n_clusters", "linkage"],
#     "gmm": ["n_components", "covariance_type", "n_init", "random_state"],
# }


# def params_of(result: dict) -> dict:
#     p = result["model"].get_params()
#     return {k: p[k] for k in PARAM_KEYS[result["algorithm"]]}


def main():
    t0 = time.time()
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")

    print("[1/6] Loading and cleaning transactions...")
    clean, report = clean_transactions(load_raw_data())
    for k, v in report.items():
        print(f"      {k}: {v:,}")

    print("[2/6] Building RFM features...")
    rfm, snapshot = build_rfm(clean)
    scaled, scaler = transform_and_scale(rfm)
    print(f"      {len(rfm):,} customers, snapshot date {snapshot.date()}")

    print("[3/6] Training 3 algorithms x K=2..8 (21 runs)...")
    results = run_all_experiments(scaled)
    table = results_to_dataframe(results)

    print("[4/6] Selecting recommended model and computing PCA...")
    algo, k, _ = select_best_run(table, **SELECTION_RULES)
    print(f"      Recommended: {algo}, K={k}")
    coords, explained = compute_pca(scaled, scaled.index)

    print("[5/6] Saving to SQLite...")
    conn = db.get_connection()
    try:
        db.init_db(conn)

        customers_df = (
            rfm.join(coords)
            .rename_axis("customer_id")
            .rename(columns={
                "Recency": "recency", "Frequency": "frequency",
                "Monetary": "monetary", "AvgOrderValue": "average_order_value",
                "AvgQuantity": "average_quantity", "PC1": "pc1", "PC2": "pc2",
            })
            .reset_index()
        )
        db.save_customers(conn, customers_df)

        selected_run_id = None
        for r in results:
            m = r["metrics"]
            run_id = db.insert_analysis_run(conn, {
                "dataset_name": DATASET_NAME,
                "algorithm": r["algorithm"],
                "n_clusters": r["k"],
                "parameters_json": __import__("json").dumps(params_of(r)),
                "silhouette_score": m["silhouette"],
                "davies_bouldin_score": m["davies_bouldin"],
                "calinski_harabasz_score": m["calinski_harabasz"],
                "inertia": r.get("inertia"),
                "aic": r.get("aic"),
                "bic": r.get("bic"),
                "smallest_cluster_pct": m["smallest_cluster_pct"],
                "largest_cluster_pct": m["largest_cluster_pct"],
                "created_at": created_at,
            })
            db.save_assignments(conn, run_id, rfm.index, r["labels"])
            profiles = name_segments(build_profiles(rfm, r["labels"]))
            db.save_profiles(conn, run_id, profiles)

            if r["algorithm"] == algo and r["k"] == k:
                selected_run_id = run_id

        db.mark_selected(conn, selected_run_id)

        db.save_info(conn, "dataset", {
            "name": DATASET_NAME,
            "attribution": "Chen, D. (2015). Online Retail [Dataset]. UCI Machine "
                           "Learning Repository. https://doi.org/10.24432/C5BW33 (CC BY 4.0)",
        })
        db.save_info(conn, "cleaning_report", report)
        db.save_info(conn, "snapshot_date", str(snapshot.date()))
        db.save_info(conn, "summary", {
            "customers": int(len(rfm)),
            "total_revenue": round(float(rfm["Monetary"].sum()), 2),
            "average_customer_spend": round(float(rfm["Monetary"].mean()), 2),
        })
        db.save_info(conn, "pca_explained_variance_pct", explained)
        db.save_info(conn, "selected_run", {
            "run_id": selected_run_id, "algorithm": algo, "k": k,
        })
        db.save_info(conn, "selection_rules", SELECTION_RULES)
        db.save_info(conn, "model_features", MODEL_FEATURES)
        db.save_info(conn, "random_state", RANDOM_STATE)
        db.save_info(conn, "created_at", created_at)
        conn.commit()
    finally:
        conn.close()

    print("[6/6] Saving selected model with Joblib...")
    selected = next(r for r in results if r["algorithm"] == algo and r["k"] == k)
    models_dir = PROJECT_ROOT / "models"
    models_dir.mkdir(exist_ok=True)
    joblib.dump(
        {
            "algorithm": algo, "k": k, "model": selected["model"],
            "scaler": scaler, "features": MODEL_FEATURES,
            "random_state": RANDOM_STATE, "created_at": created_at,
        },
        models_dir / "selected_model.joblib",
    )

    print(f"\nDone in {time.time() - t0:.1f}s. Database: {db.DB_PATH}")


if __name__ == "__main__":
    main()