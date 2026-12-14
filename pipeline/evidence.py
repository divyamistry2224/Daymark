"""Build or check the portable public SQL snapshot. Uses only Python's standard library."""
import argparse
import csv
import hashlib
import json
import sqlite3
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
MANIFEST = DATA / "sources.csv"
SNAPSHOT = DATA / "daymark-public.sqlite"
SCHEMA = """
CREATE TABLE sources (
    month TEXT PRIMARY KEY, url TEXT NOT NULL, bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL, aggregateSha256 TEXT NOT NULL,
    rows INTEGER, missing INTEGER, outside INTEGER, accepted INTEGER,
    CHECK (rows = accepted + outside + missing)
);
CREATE TABLE pickups (
    day TEXT, shift_id INTEGER CHECK (shift_id BETWEEN 0 AND 3),
    trips INTEGER NOT NULL CHECK (trips > 0), PRIMARY KEY(day, shift_id)
) WITHOUT ROWID;
CREATE TABLE economic (
    series TEXT, month TEXT, value REAL NOT NULL, PRIMARY KEY(series, month)
) WITHOUT ROWID;
CREATE TABLE holdout (
    day TEXT, shift_id INTEGER, actual INTEGER NOT NULL,
    last_week REAL NOT NULL, four_week_mean REAL NOT NULL, lightgbm REAL NOT NULL,
    PRIMARY KEY(day, shift_id), FOREIGN KEY(day, shift_id) REFERENCES pickups(day, shift_id)
) WITHOUT ROWID;
CREATE VIEW scores AS
SELECT count(*) AS shifts,
  round(100.0 * sum(abs(last_week - actual)) / sum(actual), 5) AS last_week,
  round(100.0 * sum(abs(four_week_mean - actual)) / sum(actual), 5) AS four_week_mean,
  round(100.0 * sum(abs(lightgbm - actual)) / sum(actual), 5) AS lightgbm
FROM holdout;
"""


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def prepare(dataset, out, raw):
    report = json.loads((ROOT / "releases/evaluation.json").read_text())
    require(digest(dataset) == report["datasetHash"], "Dataset differs from scored release")
    require(digest(ROOT / "releases/scorer.json") == report["scorerSha256"], "Scorer mismatch")
    payload = json.loads(dataset.read_text())
    sources = payload["sources"]
    require(sources == report["sources"], "Source manifest mismatch")
    if raw:
        for entry in sources:
            path = raw / (entry["month"] + ".parquet")
            require(digest(path) == entry["sha256"], f"Source changed: {path}")
        print("Verified", len(sources), "raw Parquet checksums")
    columns = "month url bytes sha256 aggregateSha256 rows missing outside accepted".split()
    with (out / MANIFEST.name).open("w", newline="") as handle:
        writer = csv.DictWriter(handle, columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sources)

    series = json.loads((ROOT / "economic.json").read_text())["series"]
    db = sqlite3.connect(out / SNAPSHOT.name)
    try:
        with db:
            db.execute("PRAGMA foreign_keys = ON")
            db.executescript(SCHEMA)
            db.executemany("INSERT INTO sources VALUES (?,?,?,?,?,?,?,?,?)",
                           [[entry[k] for k in columns] for entry in sources])
            db.executemany("INSERT INTO pickups VALUES (?,?,?)", (
                (day, i, n) for day, counts in zip(payload["dates"], payload["counts"], strict=True)
                for i, n in enumerate(counts)))
            db.executemany("INSERT INTO economic VALUES (?,?,?)", (
                (name, month, value) for name, pairs in series.items() for month, value in pairs))
            db.executemany("INSERT INTO holdout VALUES (?,?,?,?,?,?)", report["audit"]["rows"])
            require(not db.execute("""
                SELECT month FROM sources s WHERE accepted IS NOT
                (SELECT sum(trips) FROM pickups WHERE substr(day,1,7)=s.month)
            """).fetchall(), "Monthly totals disagree")
            require(db.execute("SELECT count(*),sum(trips) FROM pickups").fetchone() ==
                    (report["days"] * 4, report["stats"]["accepted"]), "Pickup totals disagree")
            require(not db.execute("""
                SELECT 1 FROM holdout JOIN pickups USING(day,shift_id) WHERE actual != trips
            """).fetchone(), "Test outcomes disagree with raw counts")
            score = db.execute("SELECT * FROM scores").fetchone()
            require(score[0] == 224 and all(abs(a-b) < 0.00002 for a,b in
                    zip(score[1:], report["audit"]["wape"], strict=True)), "Test WAPE mismatch")
            print("Held-out shifts and WAPE (%)", score)
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATA / "dataset.json")
    parser.add_argument("--raw", type=Path, help="Verify all 30 raw files in this directory")
    parser.add_argument("--write", action="store_true", help="Replace the public SQL and CSV snapshots")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=DATA) as temp:
        folder = Path(temp)
        prepare(args.dataset, folder, args.raw)
        if args.write:
            for path in [MANIFEST, SNAPSHOT]:
                (folder / path.name).replace(path)
        else:
            require((folder / MANIFEST.name).read_bytes() == MANIFEST.read_bytes(), "CSV mismatch")
            with sqlite3.connect(SNAPSHOT.as_uri() + "?mode=ro", uri=True) as db:
                require(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "Invalid SQLite")
                db.execute("ATTACH DATABASE ? AS fresh", [str(folder / SNAPSHOT.name)])
                for table in ["sources", "economic", "pickups", "holdout", "scores"]:
                    for a, b in [("main", "fresh"), ("fresh", "main")]:
                        diff = f"SELECT * FROM {a}.{table} EXCEPT SELECT * FROM {b}.{table}"
                        require(not db.execute(diff).fetchone(), f"Snapshot mismatch in {table}")
            print("Public database and source manifest match the release.")


if __name__ == "__main__":
    main()
