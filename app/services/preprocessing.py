from pathlib import Path

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = PROJECT_ROOT / "data"
EXCEL_PATH = DATA_DIR / "Online Retail.xlsx"
CACHE_PATH = DATA_DIR / "online_retail_raw.csv"  # gitignored (data/*.csv)

REQUIRED_COLUMNS = [
    "InvoiceNo", "StockCode", "Description", "Quantity",
    "InvoiceDate", "UnitPrice", "CustomerID", "Country",
]


def validate_columns(df: pd.DataFrame) -> None:
    missing = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing:
        raise ValueError(f"Dataset is missing required columns: {missing}")


def load_raw_data(use_cache: bool = True) -> pd.DataFrame:
    """Load the raw transactions. Reading the Excel file is slow, so the
    first run saves a CSV cache that later runs reuse."""
    if use_cache and CACHE_PATH.exists():
        df = pd.read_csv(
            CACHE_PATH,
            dtype={"InvoiceNo": str, "StockCode": str},
            parse_dates=["InvoiceDate"],
        )
    else:
        if not EXCEL_PATH.exists():
            raise FileNotFoundError(
                f"{EXCEL_PATH} not found. Unzip data/online_retail.zip first."
            )
        df = pd.read_excel(
            EXCEL_PATH, dtype={"InvoiceNo": str, "StockCode": str}
        )
        df.to_csv(CACHE_PATH, index=False)

    validate_columns(df)
    return df


def clean_transactions(df: pd.DataFrame):
    """Apply the cleaning rules from the README.
    Returns (clean_df, report) where report counts rows removed per step."""
    report = {"raw_rows": len(df)}
    df = df.copy()

    # 1. Records without a usable customer ID
    before = len(df)
    df = df.dropna(subset=["CustomerID"])
    report["removed_missing_customer"] = before - len(df)

    # 2. Cancellation invoices (invoice numbers starting with 'C')
    before = len(df)
    df = df[~df["InvoiceNo"].str.startswith("C")]
    report["removed_cancellations"] = before - len(df)

    # 3. Invalid quantities
    before = len(df)
    df = df[df["Quantity"] > 0]
    report["removed_invalid_quantity"] = before - len(df)

    # 4. Non-positive unit prices
    before = len(df)
    df = df[df["UnitPrice"] > 0]
    report["removed_invalid_price"] = before - len(df)

    # 5. Transaction value and clean types
    df["CustomerID"] = df["CustomerID"].astype(int)
    df["TotalPrice"] = df["Quantity"] * df["UnitPrice"]

    report["clean_rows"] = len(df)
    report["customers_retained"] = df["CustomerID"].nunique()
    return df.reset_index(drop=True), report