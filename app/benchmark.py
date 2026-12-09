"""Throughput and resident-memory acceptance measurements.

The headline number is measured with CPU affinity pinned to four cores and
the worker pool sized to the requested concurrency, matching the
"quad-core / >=120 queries per second over 10,000 candidates / peak RSS
<= 420 MiB" acceptance clause.
"""
from __future__ import annotations

import os
import random
import resource
import time
from concurrent.futures import ThreadPoolExecutor
from array import array
import math
from pathlib import Path

MIN_QPS = 120.0
MAX_PEAK_RSS_MIB = 420.0


def make_dense_query(dim: int, seed: int) -> array:
    rng = random.Random(seed)
    q = array("f", (rng.gauss(0.0, 1.0) for _ in range(dim)))
    norm = math.sqrt(sum(x * x for x in q)) or 1.0
    inv = 1.0 / norm
    for i in range(dim):
        q[i] *= inv
    return q


def memory_snapshot() -> dict:
    peak_kib = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss_kib = hwm_kib = None
    try:
        for line in Path("/proc/self/status").read_text(encoding="utf-8").splitlines():
            if line.startswith("VmRSS:"):
                rss_kib = int(line.split()[1])
            elif line.startswith("VmHWM:"):
                hwm_kib = int(line.split()[1])
    except OSError:
        pass
    return {
        "rss_mib": round((rss_kib if rss_kib is not None else peak_kib) / 1024.0, 1),
        "hwm_mib": round((hwm_kib if hwm_kib is not None else peak_kib) / 1024.0, 1),
        "peak_rss_mib": round(peak_kib / 1024.0, 1),
        "limit_mib": MAX_PEAK_RSS_MIB,
    }


def _percentile(sorted_values: list[float], p: float) -> float:
    if not sorted_values:
        return 0.0
    idx = min(len(sorted_values) - 1, int(p * len(sorted_values)))
    return round(sorted_values[idx], 3)


def run_benchmark(engine, n_queries: int = 240, concurrency: int = 4,
                  cores: int | None = 4, seed: int = 777, warmup: int = 24) -> dict:
    n_queries = max(32, int(n_queries))
    concurrency = max(1, min(16, int(concurrency)))

    old_affinity = None
    pinned = False
    if hasattr(os, "sched_getaffinity"):
        old_affinity = os.sched_getaffinity(0)
        if cores:
            allowed = sorted(old_affinity)[:max(1, int(cores))]
            try:
                os.sched_setaffinity(0, allowed)
                pinned = True
            except OSError:
                pinned = False

    try:
        queries = [make_dense_query(engine.D, seed + i)
                  for i in range(n_queries + warmup)]
        for q in queries[:warmup]:
            engine.retrieve(q, 0, 1, k=10)

        def timed(q) -> float:
            t0 = time.perf_counter()
            engine.retrieve(q, 0, 1, k=10)
            return (time.perf_counter() - t0) * 1000.0

        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            latencies = list(pool.map(timed, queries[warmup:]))
        wall_s = time.perf_counter() - t_start
    finally:
        if pinned and old_affinity is not None:
            try:
                os.sched_setaffinity(0, old_affinity)
            except OSError:
                pass

    latencies.sort()
    qps = n_queries / wall_s
    mem = memory_snapshot()
    qps_pass = qps >= MIN_QPS
    mem_pass = mem["peak_rss_mib"] <= MAX_PEAK_RSS_MIB
    return {
        "n_queries": n_queries,
        "concurrency": concurrency,
        "cores_pinned": int(cores) if cores and pinned else None,
        "host_cores": os.cpu_count(),
        "wall_ms": round(wall_s * 1000.0, 1),
        "qps": round(qps, 1),
        "min_qps_required": MIN_QPS,
        "latency_ms": {
            "mean": round(sum(latencies) / len(latencies), 3),
            "p50": _percentile(latencies, 0.50),
            "p95": _percentile(latencies, 0.95),
            "p99": _percentile(latencies, 0.99),
            "max": round(max(latencies), 3),
        },
        "memory": mem,
        "qps_pass": qps_pass,
        "memory_pass": mem_pass,
        "pass": qps_pass and mem_pass,
    }
