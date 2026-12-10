import numpy as np
from sklearn.cluster import AgglomerativeClustering, KMeans
from sklearn.mixture import GaussianMixture

from app.services.evaluation import compute_metrics

RANDOM_STATE = 42
DEFAULT_K_RANGE = range(2, 9)  # K = 2 .. 8
ALGORITHMS = ["kmeans", "agglomerative", "gmm"]


def fit_kmeans(X, k: int):
    model = KMeans(n_clusters=k, n_init=10, random_state=RANDOM_STATE)
    labels = model.fit_predict(X)
    return model, labels, {"inertia": round(float(model.inertia_), 2)}


def fit_agglomerative(X, k: int):
    # Ward linkage minimises within-cluster variance, like K-Means
    model = AgglomerativeClustering(n_clusters=k, linkage="ward")
    labels = model.fit_predict(X)
    return model, labels, {}


def fit_gmm(X, k: int):
    model = GaussianMixture(
        n_components=k,
        covariance_type="full",
        n_init=5,
        random_state=RANDOM_STATE,
    )
    labels = model.fit(X).predict(X)
    extra = {
        "aic": round(float(model.aic(X)), 2),
        "bic": round(float(model.bic(X)), 2),
    }
    return model, labels, extra


FIT_FUNCTIONS = {
    "kmeans": fit_kmeans,
    "agglomerative": fit_agglomerative,
    "gmm": fit_gmm,
}


def run_single_experiment(X, algorithm: str, k: int) -> dict:
    """Fit one model and evaluate it on the same scaled data."""
    X = np.asarray(X)
    model, labels, extra = FIT_FUNCTIONS[algorithm](X, k)
    return {
        "algorithm": algorithm,
        "k": k,
        "model": model,
        "labels": labels,
        "metrics": compute_metrics(X, labels),
        **extra,
    }


def run_all_experiments(X, k_range=DEFAULT_K_RANGE, algorithms=ALGORITHMS) -> list:
    """Run every algorithm for every K on the same customer population."""
    results = []
    for algorithm in algorithms:
        for k in k_range:
            results.append(run_single_experiment(X, algorithm, k))
    return results