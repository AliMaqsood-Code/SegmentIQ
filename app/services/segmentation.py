import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from scipy.optimize import linear_sum_assignment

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
# Typical average (R, F, M) quintile scores of the standard RFM segments.
# Each cluster is matched to its closest archetype, and no two clusters in a
# run share one, so every name describes the cluster it labels.
ARCHETYPES = [
    ("Champions", (4.7, 4.7, 4.7),
     "Bought recently, buy often and spend the most."),
    ("Loyal Customers", (3.2, 4.2, 4.2),
     "Buy often and spend well, with a purchase in the fairly recent past."),
    ("Potential Loyalists", (4.2, 2.6, 2.6),
     "Recent customers with moderate activity who could become loyal."),
    ("New Customers", (4.7, 1.4, 1.7),
     "Very recent buyers with only one or two orders so far."),
    ("Promising", (3.6, 1.8, 2.0),
     "Fairly recent, low-frequency buyers with modest spend."),
    ("Need Attention", (3.0, 3.0, 3.0),
     "Middling on every measure; engagement may start to slip."),
    ("About To Sleep", (2.4, 2.0, 2.1),
     "Below-average recency and activity, drifting away."),
    ("At Risk", (1.8, 3.6, 3.6),
     "Used to buy often and spend well but have not purchased for a while."),
    ("Can't Lose Them", (1.3, 4.7, 4.7),
     "Among the biggest historical spenders, but gone quiet. Worth winning back."),
    ("Hibernating", (1.8, 1.8, 2.0),
     "Old, infrequent, low-spend purchases."),
    ("Lost", (1.2, 1.2, 1.3),
     "Longest inactive, with the lowest activity and spend."),
]

# Largest distance (in score points) at which a standard name is still used.
FIT_LIMIT = 1.3


def _descriptive_name(r: float, f: float, m: float):
    """Name built from the cluster's own numbers, for groups that do not
    closely match a standard RFM segment."""
    recency = "Recent" if r >= 3.7 else "Mid-recency" if r >= 2.3 else "Lapsed"
    value = (f + m) / 2
    level = "high-value" if value >= 3.7 else "mid-value" if value >= 2.3 else "low-value"
    return (
        f"{recency} {level} buyers",
        "A distinct group that does not closely match a standard RFM segment; "
        "the averages below describe it.",
    )


def _make_unique(names: list, scores: np.ndarray) -> list:
    """If two clusters still share a name, add the trait that separates them."""
    names = list(names)
    traits = [("more recent", "less recent"),
              ("more frequent", "less frequent"),
              ("higher spend", "lower spend")]
    for name in set(names):
        idx = [i for i, n in enumerate(names) if n == name]
        if len(idx) < 2:
            continue
        spread = scores[idx].max(axis=0) - scores[idx].min(axis=0)
        dim = int(np.argmax(spread))
        ordered = sorted(idx, key=lambda i: -scores[i][dim])
        for rank, i in enumerate(ordered):
            if len(ordered) == 2:
                names[i] = f"{name} ({traits[dim][rank]})"
            else:
                names[i] = f"{name} (tier {rank + 1})"
    return names


def name_segments(profiles: pd.DataFrame) -> pd.DataFrame:
    """Assign business labels from the ACTUAL cluster profiles. The labels
    are interpretations of each cluster, not ground truth."""
    profiles = profiles.copy().reset_index(drop=True)
    scores = profiles[["avg_R_score", "avg_F_score", "avg_M_score"]].to_numpy(dtype=float)
    targets = np.array([a[1] for a in ARCHETYPES], dtype=float)

    # distance from every cluster to every archetype, then the best one-to-one match
    cost = np.linalg.norm(scores[:, None, :] - targets[None, :, :], axis=2)
    names = [None] * len(profiles)
    meanings = [None] * len(profiles)
    for r, c in zip(*linear_sum_assignment(cost)):
        if cost[r, c] <= FIT_LIMIT:
            names[r], meanings[r] = ARCHETYPES[c][0], ARCHETYPES[c][2]

    for i in range(len(profiles)):
        if names[i] is None:
            names[i], meanings[i] = _descriptive_name(*scores[i])

    names = _make_unique(names, scores)

    profiles["segment_name"] = names
    profiles["description"] = [
        f"{meanings[i]} {int(row.customer_count):,} customers "
        f"({row.customer_pct}% of the base), averaging {row.average_recency:.0f} days "
        f"since last purchase, {row.average_frequency:.1f} orders and "
        f"£{row.average_monetary:,.0f} total spend. "
        f"Contributes {row.revenue_pct}% of revenue."
        for i, row in enumerate(profiles.itertuples())
    ]
    return profiles