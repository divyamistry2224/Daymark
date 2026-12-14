# Check the data behind Daymark

[Download the SQLite snapshot](daymark-public.sqlite) or browse the [source manifest](sources.csv). Both are built from public records. The database is separate from the application's writable workspace and the MLflow tracking store.

## Query the snapshot

Open the file with SQLite or a database viewer. Each shift is a six-hour block of New York local time starting at midnight, 06:00, noon or 18:00. Shift IDs run from 0 through 3.

```sql
SELECT sum(rows) AS input_rows, sum(accepted) AS in_month,
       sum(outside) AS outside_month, sum(missing) AS missing_time
FROM sources;

SELECT shift_id, round(avg(trips)) AS mean_friday_pickups
FROM pickups
WHERE strftime('%w', day) = '5'
GROUP BY shift_id ORDER BY shift_id;

SELECT * FROM scores;

SELECT day, shift_id, actual, last_week, four_week_mean, lightgbm
FROM holdout
ORDER BY abs(lightgbm - actual) DESC LIMIT 10;
```

The first query should return 114,768,748 input records, 114,767,976 accepted, 772 outside the file month and zero missing pickup times. The `scores` view calculates WAPE directly from the 224 held-out observations. It reports 10.26113%, 11.32222% and 7.80739% in model order. The `economic` table also contains the 16 monthly series in [economic.json](../economic.json). Their units differ by series.

## Verify offline

Run `python pipeline/evidence.py` in the repository root with Python 3.11 or later. The check hashes the [training dataset](dataset.json) and scorer, reconciles monthly totals, matches held-out actuals to the underlying shift counts and checks the SQL results against the [release](../releases/evaluation.json). Use `--write` to regenerate the database and CSV from the bundled files.

## Verify from the original trip files

The [NYC Taxi and Limousine Commission](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page) publishes the trip files. The [CSV manifest](sources.csv) links directly to each month from May 2024 to October 2026. For a single example, download [May 2024](https://d37ci6vzurychx.cloudfront.net/trip-data/yellow_tripdata_2024-05.parquet). The complete source is 1,957,316,522 bytes. Only aggregated pickup counts are needed to train the model.

Follow the [Python environment setup](../pipeline/README.md), then run these commands from the repository root in a fresh checkout.

```sh
.venv/bin/python pipeline/ingest.py
.venv/bin/python pipeline/evidence.py --raw .daymark/raw --dataset .daymark/dataset.json
.venv/bin/python pipeline/train.py --out candidate
cmp candidate/scorer.json releases/scorer.json
```

Ingestion uses DuckDB to read each original Parquet file. The verification step checks all 30 SHA-256 digests and the aggregate dataset against the release. A publisher revision or a change in the Parquet writer may produce different hashes. Inspect the affected month before accepting a new release. The training run creates its own local MLflow database and run identifiers.

To train offline after installing the dependencies, copy `data/dataset.json` into a new `.daymark/` directory and run the last two commands. This path skips raw-file verification.
