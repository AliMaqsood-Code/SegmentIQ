import numpy as np
import pandas as pd
from sklearn.metrics import (
    calinski_harabasz_score,
    davies_bouldin_score,
    silhouette_score,
)


def compute_metrics(X, labels) -> dict:
    """Internal clustering metrics. These are unsupervised metrics, so
    classification accuracy is deliberately not reported."""
    labels = np.asarray(labels)
    n_clusters = len(np.unique(labels))
    sizes = np.bincount(labels)

    metrics = {
        "n_clusters": int(n_clusters),
        "smallest_cluster_pct": round(float(sizes.min() / len(labels) * 100), 2),
        "largest_cluster_pct": round(float(sizes.max() / len(labels) * 100), 2),
        "silhouette": None,
        "davies_bouldin": None,
        "calinski_harabasz": None,
    }

    # These metrics need at least 2 clusters
    if n_clusters >= 2:
        metrics["silhouette"] = round(float(silhouette_score(X, labels)), 4)
        metrics["davies_bouldin"] = round(float(davies_bouldin_score(X, labels)), 4)
        metrics["calinski_harabasz"] = round(
            float(calinski_harabasz_score(X, labels)), 2
        )
    return metrics


def results_to_dataframe(results: list) -> pd.DataFrame:
    """Flatten experiment results into a comparison table
    (drops the labels and fitted model objects)."""
    rows = []
    for r in results:
        row = {"algorithm": r["algorithm"], "k": r["k"]}
        row.update(r["metrics"])
        row["inertia"] = r.get("inertia")
        row["aic"] = r.get("aic")
        row["bic"] = r.get("bic")
        rows.append(row)
    return pd.DataFrame(rows)