import numpy as np
from sklearn.cluster import AgglomerativeClustering, KMeans
from sklearn.mixture import GaussianMixture

from app.services.evaluation import compute_metrics

RANDOM_STATE = 42
DEFAULT_K_RANGE = range(2, 9)  # K = 2 .. 8
ALGORITHMS = ["kmeans", "agglomerative", "gmm"]

DEFAULT_PARAMS = {
    "kmeans": {"n_init": 10},
    "agglomerative": {"linkage": "ward"},
    "gmm": {"covariance_type": "full", "n_init": 5},
}

# Parameters recorded for each run (used for traceability and duplicate checks)
PARAM_KEYS = {
    "kmeans": ["n_clusters", "n_init", "random_state"],
    "agglomerative": ["n_clusters", "linkage"],
    "gmm": ["n_components", "covariance_type", "n_init", "random_state"],
}


def fit_kmeans(X, k: int, params=None):
    p = {**DEFAULT_PARAMS["kmeans"], **(params or {})}
    model = KMeans(n_clusters=k, n_init=p["n_init"], random_state=RANDOM_STATE)
    labels = model.fit_predict(X)
    return model, labels, {"inertia": round(float(model.inertia_), 2)}


def fit_agglomerative(X, k: int, params=None):
    p = {**DEFAULT_PARAMS["agglomerative"], **(params or {})}
    model = AgglomerativeClustering(n_clusters=k, linkage=p["linkage"])
    labels = model.fit_predict(X)
    return model, labels, {}


def fit_gmm(X, k: int, params=None):
    p = {**DEFAULT_PARAMS["gmm"], **(params or {})}
    model = GaussianMixture(
        n_components=k,
        covariance_type=p["covariance_type"],
        n_init=p["n_init"],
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


def run_single_experiment(X, algorithm: str, k: int, params=None) -> dict:
    """Fit one model and evaluate it on the same scaled data."""
    X = np.asarray(X)
    model, labels, extra = FIT_FUNCTIONS[algorithm](X, k, params)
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


def params_of(result: dict) -> dict:
    """The recorded parameters of a fitted run."""
    p = result["model"].get_params()
    return {key: p[key] for key in PARAM_KEYS[result["algorithm"]]}