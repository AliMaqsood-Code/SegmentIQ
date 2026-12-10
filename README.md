# SegmentIQ

## Customer Segmentation & Behaviour Intelligence Platform

SegmentIQ is a machine-learning-powered customer analytics application
that transforms retail transaction data into meaningful customer
segments. It uses RFM (Recency, Frequency, Monetary) feature
engineering, compares multiple unsupervised clustering algorithms,
evaluates cluster quality, and presents the results through an
interactive business intelligence dashboard.

> **Project timeline:** 2-day MVP\
> **Project type:** Unsupervised Machine Learning + Data Analytics + Web
> Application

------------------------------------------------------------------------

## 1. Project Objectives

The main objectives of SegmentIQ are to:

-   Convert raw transaction records into customer-level behavioural
    features.
-   Segment customers using multiple clustering algorithms.
-   Compare models using appropriate unsupervised-learning evaluation
    metrics.
-   Visualize customer groups in a reduced two-dimensional feature
    space.
-   Generate interpretable customer segment profiles.
-   Provide an interactive dashboard for exploring customers and
    business insights.

SegmentIQ is an analytical decision-support tool. It does not
automatically launch marketing campaigns or make decisions about
individual customers.

## 2. Dataset

**Primary dataset:** [UCI Online Retail
Dataset](https://archive.ics.uci.edu/dataset/352/online+retail)

The dataset contains transactions from a UK-based online retail
business. It includes fields such as:

-   Invoice number
-   Product stock code and description
-   Quantity
-   Invoice date
-   Unit price
-   Customer ID
-   Country

The dataset contains approximately 541,909 transaction records.

### Data preparation

The preprocessing pipeline will:

1.  Load and validate the transaction data.
2.  Remove records without a usable customer ID.
3.  Identify and exclude cancellation invoices.
4.  Exclude invalid quantities and non-positive unit prices from
    purchase-value calculations.
5.  Calculate transaction value using `Quantity × UnitPrice`.
6.  Aggregate transactions at customer level.
7.  Generate RFM and optional supporting features.
8.  Transform skewed numerical features where appropriate.
9.  Scale model input features before clustering.

The exact number of customers retained will depend on the cleaning rules
and should be reported by the application after preprocessing.

## 3. Feature Engineering

SegmentIQ uses **RFM analysis** as its primary customer representation.

  Feature     Description
  ----------- ----------------------------------------------------------
  Recency     Number of days since the customer's most recent purchase
  Frequency   Number of distinct invoices/orders made by the customer
  Monetary    Total purchase value attributed to the customer

Optional supporting features:

-   **Average Order Value:** Total monetary value divided by the number
    of distinct invoices.
-   **Average Quantity:** Average quantity purchased per invoice.

A snapshot date will be set to one day after the latest valid invoice
date in the dataset. Recency is calculated relative to this date.

Original RFM values will be retained for business interpretation.
Transformed and scaled values will be used as model inputs.

## 4. Machine Learning Models

The MVP compares three clustering algorithms.

### 4.1 K-Means

The primary clustering model. It assigns customers to groups based on
distance from cluster centroids.

Planned experiments:

-   Test a controlled range of cluster counts, such as K = 2 through K =
    8.
-   Record inertia and clustering evaluation metrics.
-   Use a fixed random seed for reproducibility.

### 4.2 Agglomerative Clustering

A hierarchical clustering algorithm that progressively merges customer
groups.

Planned experiments:

-   Test several cluster counts.
-   Compare cluster quality with K-Means.
-   Inspect cluster sizes and customer profiles.

### 4.3 Gaussian Mixture Model (GMM)

A probabilistic clustering approach that models customer groups as a
mixture of distributions.

Planned experiments:

-   Test different component counts.
-   Record AIC and BIC.
-   Compare resulting assignments using clustering evaluation metrics.

### Optional: DBSCAN

DBSCAN may be added if the core models and dashboard are complete. It
can identify dense groups and noise points without requiring a
predefined number of clusters. Its results may be less suitable for this
dataset, so it is not a required MVP deliverable.

## 5. Model Evaluation

Because this is an unsupervised clustering project, there are no
ground-truth segment labels. Ordinary classification accuracy is
therefore not an appropriate evaluation metric.

The project will use:

  -----------------------------------------------------------------------
  Metric                  Purpose                 Preferred direction
  ----------------------- ----------------------- -----------------------
  Silhouette Score        Measures cluster        Higher
                          cohesion and separation 

  Davies-Bouldin Index    Measures similarity     Lower
                          between clusters        

  Calinski-Harabasz Index Compares                Higher
                          between-cluster and     
                          within-cluster          
                          dispersion              

  Inertia                 Measures within-cluster Lower, considered
                          squared distances for   alongside cluster count
                          K-Means                 

  AIC / BIC               Model-selection         Lower
                          criteria for GMM        
  -----------------------------------------------------------------------

Model selection will consider both metric results and practical
usefulness. Cluster sizes, separation, and interpretability will be
inspected before selecting a recommended model. The application must not
assume that one metric alone determines the best model.

## 6. Customer Segment Interpretation

The application will summarize each cluster using its original RFM
values and supporting statistics.

Possible business-oriented labels include:

-   **Champions:** Recent, frequent customers with high spending.
-   **Loyal Customers:** Customers with frequent purchases and
    consistent spending.
-   **Potential Loyalists:** Relatively recent customers showing
    promising activity.
-   **At Risk:** Previously valuable customers who have not purchased
    recently.
-   **Hibernating:** Customers with older and relatively infrequent
    purchases.

These are illustrative labels, not fixed model outputs. Segment names
and descriptions must be assigned from the actual cluster profiles. The
number and nature of segments may differ between algorithms and
datasets.

## 7. Dashboard Modules

### 7.1 Overview Dashboard

-   Number of customers analysed
-   Total revenue represented in the processed data
-   Average customer spending
-   Number of generated segments
-   Customer distribution by segment
-   Revenue contribution by segment

### 7.2 Model Laboratory

-   Select a clustering algorithm
-   Configure supported model parameters
-   Run clustering experiments
-   Compare evaluation metrics
-   Display the selected model and its configuration

### 7.3 Customer Segments

-   PCA-based two-dimensional cluster visualization
-   Cluster sizes and customer percentages
-   RFM profile for each cluster
-   Revenue contribution by cluster
-   Automatically generated segment descriptions

PCA is used for visualization; it does not replace the original feature
space used for clustering.

### 7.4 Customer Explorer

-   Search by customer ID
-   Filter customers by assigned segment
-   View customer-level RFM values
-   Export filtered customer records to CSV

## 8. Technology Stack

  Layer                      Technology
  -------------------------- -----------------------
  Backend API                Python, FastAPI
  Data processing            Pandas, NumPy
  Machine learning           Scikit-learn
  Frontend                   HTML, CSS, JavaScript
  UI framework               Bootstrap 5
  Charts                     Chart.js
  Database                   SQLite
  Model persistence          Joblib
  Dimensionality reduction   PCA from Scikit-learn

## 9. Proposed Project Structure

``` text
SegmentIQ/
│
├── app/
│   ├── main.py
│   ├── routes/
│   │   ├── dashboard.py
│   │   ├── datasets.py
│   │   ├── clustering.py
│   │   └── customers.py
│   │
│   ├── services/
│   │   ├── preprocessing.py
│   │   ├── feature_engineering.py
│   │   ├── model_training.py
│   │   ├── evaluation.py
│   │   └── segmentation.py
│   │
│   ├── database/
│   │   └── db.py
│   │
│   ├── templates/
│   └── static/
│       ├── css/
│       ├── js/
│       └── assets/
│
├── data/
├── models/
├── notebooks/
├── requirements.txt
└── README.md
```

This is a proposed structure. It can be adjusted during implementation
while keeping preprocessing, model training, evaluation, API routes, and
frontend responsibilities separate.

## 10. Database Scope

SQLite will store analysis history and model-run information.

A practical MVP schema may include:

### `analysis_runs`

-   `id`
-   `dataset_name`
-   `algorithm`
-   `parameters_json`
-   `silhouette_score`
-   `davies_bouldin_score`
-   `calinski_harabasz_score`
-   `created_at`
-   `is_selected`

### `customer_segments`

-   `id`
-   `analysis_run_id`
-   `customer_id`
-   `cluster_id`
-   `recency`
-   `frequency`
-   `monetary`
-   `average_order_value`

### `segment_profiles`

-   `id`
-   `analysis_run_id`
-   `cluster_id`
-   `segment_name`
-   `description`
-   `customer_count`
-   `average_recency`
-   `average_frequency`
-   `average_monetary`

The implementation may simplify this schema if needed, but analysis runs
and their customer assignments should remain traceable.

## 11. Two-Day Development Plan

### Day 1 --- Data and Machine Learning

1.  Download and inspect the UCI dataset.
2.  Implement data cleaning and validation.
3.  Generate customer-level RFM features.
4.  Implement K-Means, Agglomerative Clustering, and GMM.
5.  Calculate evaluation metrics.
6.  Generate PCA coordinates and cluster profiles.
7.  Verify results and save model outputs.

**Day 1 deliverable:** A working, independently tested ML pipeline with
reproducible model comparisons.

### Day 2 --- API and Dashboard

1.  Build FastAPI endpoints.
2.  Set up SQLite analysis history.
3.  Build the overview dashboard.
4.  Build the model laboratory.
5.  Build the segment visualization and customer explorer.
6.  Connect frontend charts to API responses.
7.  Add CSV export.
8.  Test the full workflow and prepare documentation.

**Day 2 deliverable:** A working end-to-end application with a polished
dashboard.

## 12. MVP Scope and Exclusions

The two-day MVP prioritizes a complete and reliable segmentation
workflow.

The following are intentionally excluded from the initial version:

-   User authentication and role-based access control
-   Real-time transaction processing
-   Automated marketing campaigns
-   Deep learning
-   Product recommendation engine
-   Market basket analysis
-   Customer lifetime value prediction
-   Complex multi-dataset support

Custom CSV upload is a stretch feature. The application should first
work reliably with the supplied UCI dataset.

## 13. Expected Deliverables

-   FastAPI-based web application
-   Dataset preprocessing pipeline
-   Customer-level RFM feature engineering
-   Three implemented clustering algorithms
-   Quantitative model evaluation and comparison
-   PCA cluster visualization
-   Interpretable customer segment profiles
-   Interactive analytics dashboard
-   Customer search and filtering
-   CSV export
-   SQLite analysis history
-   Documentation with setup instructions, methodology, and screenshots

## 14. Important Methodological Notes

-   Do not display fabricated model metrics or sample results as real
    outputs.
-   Do not report classification accuracy for unsupervised clustering.
-   Use the same cleaned customer population and feature definitions
    when comparing models wherever the algorithms permit.
-   Report DBSCAN noise points separately if DBSCAN is implemented.
-   Keep original RFM values available for interpretation.
-   Use a fixed random state for stochastic experiments where supported.
-   Document preprocessing decisions because they affect the resulting
    segments.
-   Treat segment names as business interpretations of cluster profiles,
    not as ground-truth labels.

## 15. Dataset Attribution

Chen, D. (2015). **Online Retail** \[Dataset\]. UCI Machine Learning
Repository.

https://doi.org/10.24432/C5BW33

The dataset is made available under the Creative Commons Attribution 4.0
International (CC BY 4.0) license. Retain appropriate attribution when
redistributing or presenting dataset-derived work.

------------------------------------------------------------------------

**SegmentIQ --- Turning retail transactions into actionable customer
intelligence.**
