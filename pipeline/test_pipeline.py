"""Validate the real release and prevent future observations entering training."""
import json
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import duckdb
import numpy as np
from ingest import build, months
from train import design, choose, fit, H


class TimeSeriesTests(unittest.TestCase):
    def setUp(self):
        count = 365
        self.dataset = {"dates":[(date(2024,1,1)+timedelta(days=i)).isoformat() for i in range(count)],
                        "counts":[[200+i%7+k*10 for k in range(4)] for i in range(count)]}

    def test_no_future_values(self):
        origin = 335
        _, xa, pa, ya = fit(design(self.dataset), origin)
        for row in self.dataset["counts"][origin:]:
            row[0] += 1000000
        _, xb, pb, yb = fit(design(self.dataset), origin)
        np.testing.assert_equal(xa,xb)
        np.testing.assert_allclose(pa,pb)
        self.assertNotEqual(ya[0],yb[0])
        self.assertEqual(len(pb),4*H)

    def test_reject_gaps(self):
        del self.dataset["dates"][77]
        with self.assertRaises(ValueError):
            design(self.dataset)

    def test_promotion_gate(self):
        losses = [[12,10,11]]*3
        wins = [[12,10,6]]*3
        self.assertEqual(choose([12,10,8.5],np.array(losses+wins)),1)
        self.assertEqual(choose([12,10,8.5],np.array(wins+wins)),2)
        self.assertEqual(choose([12,10,9.9],np.array(wins+wins)),1)

    def test_month_boundary(self):
        self.assertEqual(list(months("2024-12","2025-02")),["2024-12","2025-01","2025-02"])

    def test_partition_integrity_and_cache(self):
        with TemporaryDirectory() as tmp, duckdb.connect() as db:
            path=Path(tmp)/"2024-02.parquet"
            db.execute("""COPY (SELECT ts AS tpep_pickup_datetime FROM generate_series(
                TIMESTAMP '2024-02-01',TIMESTAMP '2024-03-01',INTERVAL '6 hours') t(ts))
                TO ? (FORMAT parquet)""",[str(path)])
            a=build(Path(tmp),[path])
            self.assertEqual(a["sources"][0]["outside"],1)
            self.assertEqual(a["sources"][0]["accepted"],116)
            self.assertEqual(len(a["dates"]),29)
            self.assertEqual(build(Path(tmp),[path]),a)
            part=next((Path(tmp)/"daily").rglob("*.parquet"))
            part.write_bytes(b"bad")
            self.assertEqual(build(Path(tmp),[path]),a)
            db.execute("COPY (SELECT TIMESTAMP '2024-02-01' AS tpep_pickup_datetime) TO ? (FORMAT parquet)",[str(path)])
            with self.assertRaises(ValueError):
                build(Path(tmp),[path])
            self.assertEqual(json.loads((Path(tmp)/"dataset.json").read_text())["counts"],a["counts"])

if __name__=="__main__":
    unittest.main()
