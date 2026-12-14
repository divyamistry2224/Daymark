"""Stage a recorded release for review without changing the live application."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import mlflow
from mlflow import MlflowClient
from ingest import sha, atomic_json
from train import NAME


def restore(root, version, out):
    mlflow.set_tracking_uri("sqlite:///" + str((root/"tracking.db").resolve()))
    client = MlflowClient()
    run_id = client.get_model_version(NAME, str(version)).run_id
    run = client.get_run(run_id)
    if run.info.status != "FINISHED":
        raise ValueError("Incomplete training run")
    with TemporaryDirectory() as tmp:
        release = Path(client.download_artifacts(run_id, "release", tmp))
        metadata = release/"evaluation.json"
        if sha(metadata) != run.data.tags.get("report_hash"):
            raise ValueError("Unverified evaluation")
        report = json.loads(metadata.read_text())
        if sha(release/"scorer.json") != report["scorerSha256"]:
            raise ValueError("Mismatched model weights")
        if report["tracking"]["run"] != run_id or report["release"] != run.data.tags["release"]:
            raise ValueError("Invalid run ID")
        out.mkdir(parents=True, exist_ok=False)
        for filename in ("scorer.json", "evaluation.json"):
            atomic_json(out/filename,json.loads((release/filename).read_text()))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--root", type=Path,default=Path(".daymark"))
    parser.add_argument("--version", required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    restore(args.root,args.version,args.out)
