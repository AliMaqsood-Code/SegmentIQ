import numpy as np
import pandas as pd
from sklearn.decomposition import PCA


# ---------------------------------------------------------------- selection
def select_best_run(table: pd.DataFrame, min_k=4, max_k=6, min_cluster_pct=5.0):
    """Pick a recommended run using several metrics, cluster sizes and a
    practical K range. Returns (algorithm, k, ranked_candidates_df)."""
    candidates = table[
        (table["k"] >= min_k)
        & (table["k"] <= max_k)
        & (table["smallest_cluster_pct"] >= min_cluster_pct)
    ].copy()

    if candidates.empty:  # fall back to everything rather than fail
        candidates = table.copy()

    candidates["rank_silhouette"] = candidates["silhouette"].rank(ascending=False)
    candidates["rank_davies_bouldin"] = candidates["davies_bouldin"].rank(ascending=True)
    candidates["rank_calinski"] = candidates["calinski_harabasz"].rank(ascending=False)
    candidates["rank_sum"] = (
        candidates["rank_silhouette"]
        + candidates["rank_davies_bouldin"]
        + candidates["rank_calinski"]
    )
    candidates = candidates.sort_values(
        ["rank_sum", "silhouette"], ascending=[True, False]
    )
    best = candidates.iloc[0]
    return best["algorithm"], int(best["k"]), candidates


# ---------------------------------------------------------------------- PCA
def compute_pca(X, index):
    """2-D PCA coordinates for visualisation only. Clustering itself uses
    the original scaled feature space."""
    pca = PCA(n_components=2, random_state=42)
    coords = pca.fit_transform(np.asarray(X))
    coords_df = pd.DataFrame(coords, index=index, columns=["PC1", "PC2"]).round(4)
    explained = [round(float(v) * 100, 2) for v in pca.explained_variance_ratio_]
    return coords_df, explained


# ---------------------------------------------------------------- profiles
def _quintile_score(series: pd.Series) -> pd.Series:
    """1-5 score from percentile rank. Ties share a score."""
    return np.ceil(series.rank(pct=True) * 5).clip(1, 5)


def add_rfm_scores(rfm: pd.DataFrame) -> pd.DataFrame:
    scores = pd.DataFrame(index=rfm.index)
    scores["R_score"] = _quintile_score(-rfm["Recency"])  # recent = high score
    scores["F_score"] = _quintile_score(rfm["Frequency"])
    scores["M_score"] = _quintile_score(rfm["Monetary"])
    return scores


def build_profiles(rfm: pd.DataFrame, labels) -> pd.DataFrame:
    """One row per cluster, using the ORIGINAL (untransformed) RFM values."""
    df = rfm.copy()
    df["cluster_id"] = np.asarray(labels)
    df = df.join(add_rfm_scores(rfm))

    total_revenue = df["Monetary"].sum()
    g = df.groupby("cluster_id")
    size = g.size()

    profiles = pd.DataFrame(
        {
            "customer_count": size,
            "customer_pct": (size / len(df) * 100).round(2),
            "average_recency": g["Recency"].mean().round(1),
            "average_frequency": g["Frequency"].mean().round(2),
            "average_monetary": g["Monetary"].mean().round(2),
            "median_monetary": g["Monetary"].median().round(2),
            "average_order_value": g["AvgOrderValue"].mean().round(2),
            "total_revenue": g["Monetary"].sum().round(2),
            "revenue_pct": (g["Monetary"].sum() / total_revenue * 100).round(2),
            "avg_R_score": g["R_score"].mean().round(2),
            "avg_F_score": g["F_score"].mean().round(2),
            "avg_M_score": g["M_score"].mean().round(2),
        }
    ).reset_index()
    return profiles


# ------------------------------------------------------------------ naming
# (name, rule on average R/F/M scores, meaning). Order matters.
SEGMENT_RULES = [
    ("Champions",
     lambda r, f, m: r >= 3.5 and f >= 3.5 and m >= 3.5,
     "Recent, frequent buyers with high spending."),
    ("Loyal Customers",
     lambda r, f, m: r >= 2.5 and f >= 3 and m >= 3,
     "Frequent buyers with consistently good spending."),
    ("Potential Loyalists",
     lambda r, f, m: r >= 3 and (f >= 2 or m >= 2),
     "Fairly recent customers showing promising activity."),
    ("At Risk",
     lambda r, f, m: r <= 2.5 and (f >= 2.5 or m >= 2.5),
     "Previously valuable customers who have not purchased recently."),
    ("Hibernating",
     lambda r, f, m: r <= 2.5,
     "Customers with old, relatively infrequent purchases."),
]


def name_segments(profiles: pd.DataFrame) -> pd.DataFrame:
    """Assign business labels from the ACTUAL cluster profiles. The labels
    are interpretations, not ground truth, and each is used at most once."""
    profiles = profiles.copy()
    profiles["_value"] = (
        profiles["avg_R_score"] + profiles["avg_F_score"] + profiles["avg_M_score"]
    )
    used = set()
    names, notes = {}, {}

    for _, row in profiles.sort_values("_value", ascending=False).iterrows():
        r, f, m = row["avg_R_score"], row["avg_F_score"], row["avg_M_score"]
        chosen = None
        for name, rule, meaning in SEGMENT_RULES:
            if name not in used and rule(r, f, m):
                chosen = (name, meaning)
                break
        if chosen is None:
            chosen = (
                f"Other Customers (Cluster {int(row['cluster_id'])})",
                "Does not clearly match a standard RFM segment.",
            )
        used.add(chosen[0])
        names[row["cluster_id"]] = chosen[0]
        notes[row["cluster_id"]] = chosen[1]

    profiles["segment_name"] = profiles["cluster_id"].map(names)
    profiles["description"] = [
        f"{notes[row.cluster_id]} {int(row.customer_count):,} customers "
        f"({row.customer_pct}% of the base), averaging {row.average_recency:.0f} days "
        f"since last purchase, {row.average_frequency:.1f} orders and "
        f"£{row.average_monetary:,.0f} total spend. "
        f"Contributes {row.revenue_pct}% of revenue."
        for row in profiles.itertuples()
    ]
    return profiles.drop(columns="_value")