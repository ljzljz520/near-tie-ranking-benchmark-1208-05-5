"""Plain-runnable invariant tests (also collected by pytest if present).

Run:  python3 tests/test_invariants.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.acceptance import run_all  # noqa: E402


def test_acceptance_report() -> None:
    report = run_all()
    failed = [c for c in report["checks"] if not c["ok"]]
    assert not failed, "acceptance checks failed: " + "; ".join(
        f"{c['name']} -> {c['detail']}" for c in failed)
    assert report["benchmark"]["pass"]


if __name__ == "__main__":
    report = run_all()
    for c in report["checks"]:
        print(("PASS " if c["ok"] else "FAIL ") + c["name"])
    print("\nACCEPTANCE", "PASSED" if report["pass"] else "FAILED")
    sys.exit(0 if report["pass"] else 1)
