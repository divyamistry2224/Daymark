"""Stream NYC TLC Parquet into a content-addressed daily pickup warehouse."""
import argparse
import calendar
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
import json
import os
from pathlib import Path
import time

import duckdb
import httpx

ORIGIN = "https://d37ci6vzurychx.cloudfront.net/trip-data/yellow_tripdata_"
START = "2024-05"
END = "2026-10"
POLICY = "pickup-v1"
SHIFTS = ["Overnight", "Morning", "Afternoon", "Evening"]


def months(start, end):
    a, b = [date.fromisoformat(s + "-01") for s in (start, end)]
    if a > b:
        raise ValueError("Invalid interval")
    while a <= b:
        yield a.isoformat()[:7]
        a = date(a.year + (a.month == 12), a.month % 12 + 1, 1)


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch(root, month, refresh=False):
    url = ORIGIN + month + ".parquet"
    dest = root / "raw" / (month + ".parquet")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not refresh and dest.exists():
        return dest
    tmp = dest.with_suffix(".partial")
    for i in range(3):
        try:
            with httpx.stream("GET", url, timeout=120, follow_redirects=True) as response:
                response.raise_for_status()
                with tmp.open("wb") as output:
                    for chunk in response.iter_bytes(1024 * 1024):
                        output.write(chunk)
            with tmp.open("rb") as f:
                if f.read(4) != b"PAR1" or f.seek(-4, 2) <= 0 or f.read(4) != b"PAR1":
                    raise ValueError("Incomplete Parquet")
            os.replace(tmp, dest)
            print("Fetched", month, dest.stat().st_size, flush=True)
            return dest
        except (httpx.HTTPError, ValueError, OSError):
            if i == 2:
                raise
            time.sleep(2 ** i)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(".daymark"))
    parser.add_argument("--start", default=START)
    parser.add_argument("--end", default=END)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--download-only", action="store_true")
    args = parser.parse_args()
    ids = list(months(args.start, args.end))
    with ThreadPoolExecutor(3) as pool:
        paths = list(pool.map(lambda m: fetch(args.root, m, args.refresh), ids))
    if not args.download_only:
        build(args.root, paths)


def atomic_json(path, data):
    tmp = path.with_suffix(".pending")
    tmp.write_text(json.dumps(data, ensure_ascii=True, allow_nan=False, separators=(",", ":"))+"\n")
    tmp.replace(path)


def partition(db, root, src):
    month = src.stem
    first = date.fromisoformat(month + "-01")
    days = calendar.monthrange(first.year, first.month)[1]
    digest = sha(src)
    folder = root / "daily" / POLICY / month
    folder.mkdir(exist_ok=True, parents=True)
    target = folder / (digest + ".parquet")
    meta = target.with_suffix(".json")
    if meta.exists() and target.exists():
        prior = json.loads(meta.read_text())
        if prior["aggregateSha256"] == sha(target):
            return prior, target
    # TLC timestamps are local wall-clock values. Each record has one disposition.
    # Only the timestamp is needed to count demand. Never publish trip details.
    batches = db.execute("""
        WITH events AS (
          SELECT tpep_pickup_datetime AS ts FROM read_parquet(?)
        )
        SELECT CASE WHEN ts IS NULL THEN 'missing'
                    WHEN ts < ? OR ts >= ? + INTERVAL '1 month' THEN 'outside'
                    ELSE 'accepted' END AS disposition,
          CASE WHEN disposition='accepted' THEN ts::date END AS pickup_day,
          CASE WHEN disposition='accepted' THEN hour(ts)//6 END AS shift_id,
          count(*) AS trips FROM events GROUP BY ALL
    """, [str(src), first, first]).fetchall()
    valid = sorted((day, shift, count) for flag, day, shift, count in batches if flag == 'accepted')
    if len(valid) != days*4 or min(n for _,_,n in valid) <= 0:
        raise ValueError(f"Missing shift or day in {month}")
    counts = {k: sum(n for flag, _, _, n in batches if flag == k)
              for k in ('missing','outside','accepted')}
    total = sum(counts.values())
    if counts["accepted"] < .98*total:
        raise ValueError(f"Excess invalid pickups in {month}")
    db.execute("CREATE OR REPLACE TEMP TABLE pickups(day DATE, shift_id INT, trips BIGINT)")
    db.executemany("INSERT INTO pickups VALUES (?,?,?)", valid)
    temp = target.with_suffix(".tmp")
    db.execute("COPY (SELECT * FROM pickups ORDER BY day, shift_id) TO ? (FORMAT parquet, COMPRESSION zstd)", [str(temp)])
    temp.replace(target)
    result = dict(month=month, url=ORIGIN+month+".parquet", bytes=src.stat().st_size,
                  sha256=digest, aggregateSha256=sha(target), rows=total, **counts)
    atomic_json(meta, result)
    print("Validated", month, total, flush=True)
    return result, target


def build(root, paths):
    if not paths or [p.stem for p in paths] != list(months(paths[0].stem, paths[-1].stem)):
        raise ValueError("Need consecutive unique months")
    with duckdb.connect(config={"threads":2, "memory_limit":"768MB"}) as db:
        releases, daily = zip(*(partition(db, root, p) for p in paths))
        days = db.execute("""
            SELECT day, list(trips ORDER BY shift_id) FROM read_parquet(?)
            GROUP BY day ORDER BY day
        """, [[str(p) for p in daily]]).fetchall()
    if sum(sum(v) for d,v in days) != sum(m["accepted"] for m in releases):
        raise ValueError("Pickup totals do not reconcile")
    dataset = {"policy":POLICY, "sources":releases, "dates":[d.isoformat() for d,_ in days],
               "counts":[v for _,v in days]}
    atomic_json(root/"dataset.json",dataset)
    print("Complete",len(days),"days",sum(m["rows"] for m in releases),"source rows")
    return dataset


if __name__ == "__main__":
    main()
