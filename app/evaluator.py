"""Mixed-batch runner with configurable concurrency and live head/tail swap.

A run is a batch of query jobs: all 110 controlled case probes interleaved
with deterministic filler queries. Worker threads claim jobs from a shared
pending list under a lock; ``swap_head_tail`` exchanges the next unclaimed
head job with the last pending tail job while the batch is in flight.
Scoring itself is deterministic, so neither concurrency nor batch ordering
may change any case's ranks — the evaluator verifies that invariant.
"""
from __future__ import annotations

import random
import threading
import time
import uuid
from collections import deque
from typing import Any

from .benchmark import make_dense_query, memory_snapshot

ORDER_MODES = ("normal", "head_tail_swap", "shuffle")
DEFAULT_CONCURRENCY = 4
DEFAULT_BATCH_SIZE = 256
MAX_BATCH_SIZE = 4096
HISTORY_LIMIT = 12


def normalize_params(params: dict | None, n_cases: int) -> dict:
    params = params or {}
    try:
        concurrency = int(params.get("concurrency", DEFAULT_CONCURRENCY))
    except (TypeError, ValueError):
        concurrency = DEFAULT_CONCURRENCY
    concurrency = max(1, min(16, concurrency))
    order = params.get("order", "normal")
    if order not in ORDER_MODES:
        order = "normal"
    try:
        batch_size = int(params.get("batch_size", DEFAULT_BATCH_SIZE))
    except (TypeError, ValueError):
        batch_size = DEFAULT_BATCH_SIZE
    batch_size = max(n_cases, min(MAX_BATCH_SIZE, batch_size))
    try:
        seed = int(params.get("seed", 20261209))
    except (TypeError, ValueError):
        seed = 20261209
    return {"concurrency": concurrency, "order": order,
            "batch_size": batch_size, "seed": seed}


def build_jobs(dataset, params: dict) -> list[dict]:
    """Build the ordered mixed batch. Job objects carry their query vector."""
    n_cases = len(dataset.cases)
    case_jobs: list[dict] = [
        {"kind": "case", "case_id": case["case_id"],
         "q": dataset.case_query(case["case_id"])}
        for case in dataset.cases
    ]
    n_filler = params["batch_size"] - n_cases
    filler_jobs: list[dict] = [
        {"kind": "filler", "q": make_dense_query(dataset.D, params["seed"] * 100_003 + i)}
        for i in range(n_filler)
    ]

    total = len(case_jobs) + len(filler_jobs)
    slots: list[dict | None] = [None] * total
    # Evenly interleave the controlled probes among ordinary queries.
    nc = len(case_jobs)
    for k, job in enumerate(case_jobs):
        pos = min(total - 1, int((k + 0.5) * total / nc))
        slots[pos] = job
    fi = 0
    for i in range(total):
        if slots[i] is None:
            slots[i] = filler_jobs[fi]
            fi += 1

    if params["order"] == "shuffle":
        random.Random(params["seed"] ^ 0x9E3779B9).shuffle(slots)
    elif params["order"] == "head_tail_swap":
        slots[0], slots[-1] = slots[-1], slots[0]

    jobs: list[dict] = []
    for i, job in enumerate(slots):
        assert job is not None
        job["jid"] = f"J{i:04d}"
        job["order_pos"] = i
        jobs.append(job)
    return jobs


def evaluate_case(case: dict, out: dict) -> dict:
    lr, rr = out["rank0"], out["rank1"]
    ls, rs = out["score0"], out["score1"]
    problems: list[str] = []

    if case["kind"] == "tie":
        expected_side = case["tie_winner_side"]
        if lr < rr:
            engine_winner = "left"
        elif rr < lr:
            engine_winner = "right"
        else:
            engine_winner = "tie"
        score_equal = ls == rs
        ok = score_equal and engine_winner == expected_side
        if not score_equal:
            problems.append("engine float32 scores of tie pair are not bit-equal")
        if engine_winner != expected_side:
            problems.append(
                f"tie order is {engine_winner}, accession rule requires {expected_side}")
    else:
        leader = case["leader"]
        if leader == "left":
            lead_rank, other_rank = lr, rr
            lead_score, other_score = ls, rs
        else:
            lead_rank, other_rank = rr, lr
            lead_score, other_score = rs, ls
        ok = lead_rank < other_rank and lead_score > other_score
        if lead_rank >= other_rank:
            problems.append(
                f"true leader ({leader}) rank {lead_rank} is not ahead of rank {other_rank}")
        if lead_score <= other_score:
            problems.append("engine score order contradicts float64 reference")

    return {
        "ok": ok,
        "problems": problems,
        "left": {"rank": lr, "score": ls},
        "right": {"rank": rr, "score": rs},
    }


class Run:
    def __init__(self, run_id: str, params: dict, jobs: list[dict]):
        self.run_id = run_id
        self.params = params
        self.jobs = jobs
        self.lock = threading.RLock()
        self.cursor = 0
        self.done_count = 0
        self.results: dict[str, dict] = {}
        self.case_checks: dict[str, dict] = {}
        self.latencies_ms: list[float] = []
        self.processed: list[dict] = []
        self.events: list[dict] = []
        self.state = "running"
        self.started_at: float | None = None
        self.finished_at: float | None = None
        self.workers: list[threading.Thread] = []
        self.supervisor: threading.Thread | None = None
        self.done_event = threading.Event()
        self.summary: dict | None = None

    def snapshot(self, full_results: bool = True) -> dict[str, Any]:
        with self.lock:
            return {
                "run_id": self.run_id,
                "state": self.state,
                "params": dict(self.params),
                "progress": {
                    "total": len(self.jobs),
                    "completed": self.done_count,
                    "cases_done": len(self.results),
                    "cases_total": sum(1 for j in self.jobs if j["kind"] == "case"),
                },
                "events": list(self.events),
                "summary": self.summary,
                "case_results": (dict(self.results) if full_results else {}),
            }

    def summary_dict(self) -> dict:
        with self.lock:
            return {
                "run_id": self.run_id,
                "state": self.state,
                "params": dict(self.params),
                "summary": self.summary,
                "events": list(self.events),
            }


class RunManager:
    def __init__(self, dataset, engine):
        self.dataset = dataset
        self.engine = engine
        self.runs: deque[Run] = deque(maxlen=HISTORY_LIMIT)
        self._by_id: dict[str, Run] = {}

    def start(self, params: dict | None = None) -> Run:
        norm = normalize_params(params, len(self.dataset.cases))
        jobs = build_jobs(self.dataset, norm)
        run_id = "R-" + time.strftime("%m%d%H%M%S") + "-" + uuid.uuid4().hex[:4]
        run = Run(run_id, norm, jobs)
        self.runs.append(run)
        self._by_id[run_id] = run

        run.started_at = time.perf_counter()
        for wid in range(norm["concurrency"]):
            t = threading.Thread(target=self._worker, args=(run, wid),
                                 name=f"batch-worker-{wid}", daemon=True)
            t.start()
            run.workers.append(t)
        sup = threading.Thread(target=self._supervise, args=(run,),
                               name="batch-supervisor", daemon=True)
        sup.start()
        run.supervisor = sup
        return run

    def get(self, run_id: str) -> Run | None:
        return self._by_id.get(run_id)

    def list_summaries(self) -> list[dict]:
        return [r.summary_dict() for r in reversed(self.runs)]

    def wait(self, run: Run, timeout: float = 30.0) -> bool:
        return run.done_event.wait(timeout)

    # -- internals ---------------------------------------------------------
    def _claim(self, run: Run) -> tuple[dict, int] | None:
        with run.lock:
            if run.cursor >= len(run.jobs):
                return None
            job = run.jobs[run.cursor]
            pos = run.cursor
            run.cursor += 1
            return job, pos

    def _worker(self, run: Run, wid: int) -> None:
        while True:
            claimed = self._claim(run)
            if claimed is None:
                return
            job, claim_pos = claimed
            t0 = time.perf_counter()
            try:
                if job["kind"] == "case":
                    case = self.dataset.case_by_id[job["case_id"]]
                    out = self.engine.retrieve(
                        job["q"], case["left"]["row"], case["right"]["row"], k=10)
                    check = evaluate_case(case, out)
                    top10 = []
                    for rank, (row, sc) in enumerate(
                            zip(out["top_idx"], out["top_sc"]), start=1):
                        it = self.dataset.item_by_row[row]
                        top10.append({
                            "rank": rank, "row": row, "item_id": it["id"],
                            "name": it["name"], "accession": it["accession"],
                            "category": it["category"], "art": it["art"],
                            "score": sc,
                        })
                    result = {
                        "case_id": case["case_id"],
                        "kind": case["kind"],
                        "title": case["title"],
                        "featured": bool(case.get("featured")),
                        "leader_ref": case["leader"],
                        "tie_winner_side": case.get("tie_winner_side"),
                        "gap_ref": case["gap_ref"],
                        **check,
                        "top10": top10,
                        "claim_pos": claim_pos,
                        "worker": wid,
                        "latency_ms": 0.0,
                    }
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    result["latency_ms"] = round(dt_ms, 3)
                    with run.lock:
                        run.results[case["case_id"]] = result
                        run.case_checks[case["case_id"]] = check
                else:
                    out = self.engine.retrieve(job["q"], 0, 1, k=10)
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    with run.lock:
                        run.latencies_ms.append(dt_ms)
                        run.processed.append({
                            "jid": job["jid"], "kind": "filler",
                            "claim_pos": claim_pos, "worker": wid,
                            "latency_ms": round(dt_ms, 3),
                        })
            except Exception as exc:  # keep the batch alive; record failure
                dt_ms = (time.perf_counter() - t0) * 1000.0
                with run.lock:
                    run.processed.append({
                        "jid": job["jid"], "kind": job["kind"],
                        "claim_pos": claim_pos, "worker": wid,
                        "error": repr(exc), "latency_ms": round(dt_ms, 3),
                    })
            finally:
                with run.lock:
                    run.done_count += 1

    def _supervise(self, run: Run) -> None:
        for t in run.workers:
            t.join()
        run.finished_at = time.perf_counter()
        wall_s = max(run.finished_at - (run.started_at or run.finished_at), 1e-9)

        with run.lock:
            checks = list(run.case_checks.values())
            decisive = [c for cid, c in run.case_checks.items()
                        if self.dataset.case_by_id[cid]["kind"] == "decisive"]
            ties = [c for cid, c in run.case_checks.items()
                    if self.dataset.case_by_id[cid]["kind"] == "tie"]
            violations = [
                {"case_id": cid, "problems": c["problems"]}
                for cid, c in run.case_checks.items() if not c["ok"]
            ]
            all_lat = list(run.latencies_ms)
            # Case-query latencies are stored on results; fold them in too.
            all_lat.extend(r["latency_ms"] for r in run.results.values())
            all_lat.sort()

            def pct(p: float) -> float:
                if not all_lat:
                    return 0.0
                return round(all_lat[min(len(all_lat) - 1, int(p * len(all_lat)))], 3)

            total_jobs = len(run.jobs)
            summary = {
                "wall_ms": round(wall_s * 1000.0, 1),
                "qps": round(total_jobs / wall_s, 1),
                "total_jobs": total_jobs,
                "case_queries": len(run.results),
                "decisive_total": len(decisive),
                "decisive_held": sum(1 for c in decisive if c["ok"]),
                "tie_total": len(ties),
                "tie_by_accession": sum(1 for c in ties if c["ok"]),
                "violation_count": len(violations),
                "violations": violations,
                "live_swaps": len(run.events),
                "latency_ms": {
                    "mean": round(sum(all_lat) / len(all_lat), 3) if all_lat else 0.0,
                    "p50": pct(0.50), "p95": pct(0.95), "p99": pct(0.99),
                    "max": round(max(all_lat), 3) if all_lat else 0.0,
                },
                "memory": memory_snapshot(),
            }
            run.summary = summary
            run.state = "done"
        run.done_event.set()

    def swap_head_tail(self, run_id: str) -> dict:
        run = self.get(run_id)
        if run is None:
            raise KeyError(run_id)
        with run.lock:
            if run.state != "running":
                raise RuntimeError("batch already finished; head/tail swap is only allowed in flight")
            remaining = len(run.jobs) - run.cursor
            if remaining < 2:
                raise RuntimeError("fewer than 2 pending jobs remain; nothing to swap")
            head_job = run.jobs[run.cursor]
            tail_job = run.jobs[-1]
            run.jobs[run.cursor], run.jobs[-1] = tail_job, head_job
            event = {
                "seq": len(run.events) + 1,
                "at_ms": round((time.perf_counter() - (run.started_at or time.perf_counter())) * 1000, 1),
                "cursor": run.cursor,
                "remaining": remaining,
                "head_before": head_job["jid"],
                "tail_before": tail_job["jid"],
                "head_after": tail_job["jid"],
                "tail_after": head_job["jid"],
            }
            run.events.append(event)
            return event
