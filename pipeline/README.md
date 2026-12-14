# NYC yellow taxi demand pipeline

The production app serves the versioned replay at [/workspace?demand=1](https://daymark.divyamistry2224-642.workers.dev/workspace?demand=1). The separate economic feeds check for new observations when viewed. The taxi series is a fixed historical evaluation. November 2026 estimates are predictions from an October 31 cutoff. They do not measure live bookings or unmet demand.

## Reproduce the release

Run from the repository root on Linux with Python 3.12, Node 24, zip and at least 4 GB free. Use a virtual environment. Install libgomp1 if your host lacks the OpenMP runtime for LightGBM.

```sh
python -m venv .venv
.venv/bin/python -m pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/test_pipeline.py
.venv/bin/python pipeline/ingest.py --start 2024-05 --end 2026-10
.venv/bin/python pipeline/train.py --out candidate
```

The default local root is .daymark. Use --root with the same directory in both scripts to keep the dataset and MLflow state elsewhere. The trainer saves a model, calibration data and evaluation in the experiment store. The served artifact contains numeric trees, 56 forecast input vectors and matching Python outputs. The node build checks the release hash and rejects prediction differences over 0.00001 pickup. Inspect candidate/evaluation.json before copying candidate/scorer.json and candidate/evaluation.json together into releases/ and running npm run quality. The manual GitHub workflow also builds a review artifact from a chosen cutoff. Publishing is a separate decision.

## Sources and accounting

[NYC Taxi & Limousine Commission trip records](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page) are provider-submitted records and may contain errors. The pipeline downloads 30 monthly yellow taxi Parquet files for May 2024 through October 2026. Each manifest entry includes the source URL, SHA-256, size and row counts. Downloaded files are staged and checked for valid Parquet framing. DuckDB projects only the pickup timestamp and counts each in-month record once, using four six-hour blocks of New York wall time. Missing or out-of-month timestamps are excluded. Daylight saving time changes the real length of the overnight block. The source lacks a reliable unique trip ID, so duplicate source rows may count twice.

A quality check rejects any month missing a shift or with more than 2% rejected records. Immutable daily aggregates are keyed by policy and source digest. Reruns verify each aggregate hash and reuse intact partitions. Use --refresh to fetch upstream revisions. A complete contiguous run replaces dataset.json atomically. Raw trips, user data and local tracking databases stay outside the published source bundle.

## Forecast protocol

The model estimates each shift for the following 14 days directly. The LightGBM target is the ratio of trips to the previous four matching weekdays at the same shift. Inputs include weekday lags, trailing averages, shift, calendar, nearby US federal holidays and distance from the cutoff. Training at an origin includes only labels observed before that origin. Training examples overlap. The loss function is absolute error on the ratio. All predictors use the same information cutoff. Last week repeats the last observed week, including for week two.

Six disjoint validation blocks precede four final evaluation blocks. Each block has 14 days times four shifts. The procedure refits on expanding history every 14 days. WAPE equals the sum of absolute errors divided by total actual trips. Selection is frozen before evaluating the last four blocks. LightGBM must reduce validation WAPE by at least 2% relative to the better simple method and win at least four blocks. Otherwise the stronger simple method stays the default. The release refits through the final date. Historical files can be revised. This is a retrospective replay with calendar-based cutoffs, without historical publication delays or independent evaluation of future months.

## MLflow and restoration

The local MLflow experiment and registry use .daymark/tracking.db and .daymark/runs/. Keep both together at their configured absolute path. Each run logs parameters, per-fold losses, held-out errors, a native model and portable release files. The candidate alias points to the new LightGBM version. The champion alias changes only for qualifying candidates. This comparison is to simple baselines and does not replace review against a previous production champion. The hosted UI displays recorded metadata. It does not expose the tracking server.

Restore a previously verified run into a new staging directory using its own registry version number. This only works for versions that recorded a release bundle. Registry numbers are local to the tracking store.

```sh
.venv/bin/python pipeline/restore.py --version 2 --out recovered
```

The restore checks run status, model release ID, report hash and scorer hash. Review the staged release and run the same build and parity checks before replacing a deployment. Use an immutable shared artifact store and access-controlled tracking backend for multiple training hosts. The downloaded sources support retraining independently of the original tracking database.
