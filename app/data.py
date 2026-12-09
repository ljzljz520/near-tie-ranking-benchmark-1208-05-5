"""Dataset loading for the evaluation bench."""
from __future__ import annotations

import json
from array import array
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = REPO_ROOT / "data"


class Dataset:
    def __init__(self, data_dir: Path | str = DEFAULT_DATA_DIR):
        self.data_dir = Path(data_dir)
        with open(self.data_dir / "manifest.json", encoding="utf-8") as f:
            self.manifest = json.load(f)
        with open(self.data_dir / "catalog.json", encoding="utf-8") as f:
            self.catalog: list[dict] = json.load(f)
        with open(self.data_dir / "cases.json", encoding="utf-8") as f:
            payload = json.load(f)
        self.cases: list[dict] = payload["cases"]

        self.N = int(self.manifest["catalog_size"])
        self.D = int(self.manifest["dims"])
        assert len(self.catalog) == self.N
        assert len(self.cases) == self.manifest["decisive_pairs"] + self.manifest["tie_pairs"]

        self.item_by_row = {it["row"]: it for it in self.catalog}
        self.item_by_id = {it["id"]: it for it in self.catalog}
        self.case_by_id = {c["case_id"]: c for c in self.cases}

        # One-hot probe vectors for the controlled cases, shared read-only
        # across worker threads.
        self.axis_queries: dict[str, array] = {}
        for case in self.cases:
            q = array("f", [0.0]) * self.D
            q[case["query_axis"]] = 1.0
            self.axis_queries[case["case_id"]] = q

    def case_query(self, case_id: str) -> array:
        return self.axis_queries[case_id]
