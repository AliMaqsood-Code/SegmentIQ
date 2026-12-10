import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

# Features the clustering models are trained on.
MODEL_FEATURES = ["Recency", "Frequency", "Monetary"]


def build_rfm(clean_df: pd.DataFrame):
    """Aggregate transactions to one row per customer.
    Returns (rfm_df, snapshot_date)."""
    # Snapshot = one day after the latest valid invoice date
    snapshot_date = clean_df["InvoiceDate"].max().normalize() + pd.Timedelta(days=1)

    rfm = clean_df.groupby("CustomerID").agg(
        LastPurchase=("InvoiceDate", "max"),
        Frequency=("InvoiceNo", "nunique"),
        Monetary=("TotalPrice", "sum"),
        TotalQuantity=("Quantity", "sum"),
    )

    rfm["Recency"] = (snapshot_date - rfm["LastPurchase"].dt.normalize()).dt.days
    rfm["AvgOrderValue"] = rfm["Monetary"] / rfm["Frequency"]
    rfm["AvgQuantity"] = rfm["TotalQuantity"] / rfm["Frequency"]

    rfm = rfm[
        ["Recency", "Frequency", "Monetary", "AvgOrderValue", "AvgQuantity"]
    ].round(2)
    return rfm, snapshot_date


def transform_and_scale(rfm: pd.DataFrame, features=MODEL_FEATURES):
    """Log-transform (to reduce skew) then standardize the model features.
    The original RFM values in `rfm` are left untouched for interpretation.
    Returns (scaled_df, fitted_scaler)."""
    transformed = np.log1p(rfm[features])
    scaler = StandardScaler()
    scaled = pd.DataFrame(
        scaler.fit_transform(transformed),
        index=rfm.index,
        columns=features,
    )
    return scaled, scaler