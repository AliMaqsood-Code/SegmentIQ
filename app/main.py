from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.routes import clustering, customers, dashboard, datasets

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI(
    title="SegmentIQ",
    description="Customer segmentation and behaviour intelligence platform.",
    version="1.0.0",
)

app.include_router(dashboard.router, prefix="/api/dashboard", tags=["Dashboard"])
app.include_router(datasets.router, prefix="/api/dataset", tags=["Dataset"])
app.include_router(clustering.router, prefix="/api/clustering", tags=["Clustering"])
app.include_router(customers.router, prefix="/api/customers", tags=["Customers"])

app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


@app.get("/api/health", tags=["System"])
def health():
    return {"status": "ok"}


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(BASE_DIR / "templates" / "index.html")