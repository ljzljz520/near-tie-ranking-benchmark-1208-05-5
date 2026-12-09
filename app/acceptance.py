"""End-to-end acceptance checks for the retrieval bench.

Run with:  python3 -m app.acceptance
Exits non-zero if any invariant or performance/memory clause fails.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

from .benchmark import run_benchmark
from .data import Dataset
from .engine import NativeEngine
from .evaluator import RunManager

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"


def check_dataset(ds: Dataset) -> list[dict]:
    checks: list[dict] = []

    def add(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    m = ds.manifest
    add("候选总数为 10,000", ds.N == 10_000, f"N={ds.N}")
    add("向量维度 256", ds.D == 256, f"D={ds.D}")
    add("100 对明确分差样本", m["decisive_pairs"] == 100 and
        sum(1 for c in ds.cases if c["kind"] == "decisive") == 100,
        f"decisive={m['decisive_pairs']}")
    add("10 对完全等分样本", m["tie_pairs"] == 10 and
        sum(1 for c in ds.cases if c["kind"] == "tie") == 10,
        f"tie={m['tie_pairs']}")

    cup = ds.case_by_id[m["cup_case_id"]]
    cup_ok = (cup["kind"] == "decisive" and cup.get("featured")
              and abs(cup["gap_ref"] - 0.0003) < 1e-9
              and "瓷盏" in cup["left"]["name"] and "瓷盏" in cup["right"]["name"]
              and cup["leader"] == "left")
    add("含仅差 0.0003 的两件瓷盏（粉青/梅子青）", cup_ok,
        f"{cup['left']['name']} vs {cup['right']['name']} "
        f"ref={cup['ref_left_score']:.12f}/{cup['ref_right_score']:.12f} "
        f"gap={cup['gap_ref']}")

    min_gap = min(c["gap_ref"] for c in ds.cases if c["kind"] == "decisive")
    add("其余分差对 gap 均不小于 0.0003", min_gap >= 0.0003 - 1e-12,
        f"min_gap={min_gap}")

    tie_exact = all(c["ref_left_score"] == c["ref_right_score"]
                    and c["leader"] == "tie" and c.get("tie_winner_side")
                    for c in ds.cases if c["kind"] == "tie")
    add("10 对等分样本 float64 参考分逐位相等", tie_exact)

    acc_unique = len({it["accession"] for it in ds.catalog}) == ds.N
    add("公开藏号全局唯一且定宽可排序", acc_unique)

    tie_rule = True
    details = []
    for c in ds.cases:
        if c["kind"] != "tie":
            continue
        lw = c["tie_winner_side"]
        winner = c[lw]
        loser = c["left"] if lw == "right" else c["right"]
        ok = winner["acc_key"] < loser["acc_key"] and winner["accession"] < loser["accession"]
        tie_rule &= ok
        details.append(f"{c['case_id']}:{winner['accession']}<!{loser['accession']}")
    add("等分样本按公开藏号升序裁定", tie_rule, "; ".join(details[:4]) + " ...")

    top2 = all(c["ref_left_rank"] <= 2 and c["ref_right_rank"] <= 2 for c in ds.cases)
    add("每组对决两件藏品均位于 float64 参考榜前二", top2)
    return checks


def run_config_matrix(ds: Dataset, eng: NativeEngine) -> tuple[list[dict], dict]:
    manager = RunManager(ds, eng)
    configs = [
        {"concurrency": 1, "order": "normal", "batch_size": 256},
        {"concurrency": 4, "order": "normal", "batch_size": 256},
        {"concurrency": 4, "order": "head_tail_swap", "batch_size": 256},
        {"concurrency": 8, "order": "shuffle", "batch_size": 512},
    ]
    run_reports = []
    signatures: dict[str, tuple] = {}
    all_ok = True

    for cfg in configs:
        run = manager.start(cfg)
        manager.wait(run, timeout=60)
        snap = run.snapshot()
        s = snap["summary"]
        ok = (run.state == "done" and s["violation_count"] == 0
              and s["decisive_held"] == 100 and s["tie_by_accession"] == 10
              and s["case_queries"] == 110)
        all_ok &= ok
        run_reports.append({
            "params": cfg, "run_id": run.run_id, "ok": ok,
            "qps": s["qps"], "wall_ms": s["wall_ms"],
            "decisive_held": f"{s['decisive_held']}/100",
            "tie_ok": f"{s['tie_by_accession']}/10",
            "violations": s["violations"][:5],
            "latency_p95_ms": s["latency_ms"]["p95"],
        })
        for cid, res in snap["case_results"].items():
            sig = (res["left"]["rank"], res["right"]["rank"],
                   res["left"]["score"], res["right"]["score"])
            if cid in signatures and signatures[cid] != sig:
                all_ok = False
                run_reports[-1].setdefault("determinism_diff", []).append(cid)
            signatures[cid] = sig

    # ---- live head/tail swap during a large in-flight batch --------------
    run = manager.start({"concurrency": 4, "order": "normal", "batch_size": 2048})
    swap_events = []
    swap_error = None
    try:
        ev = manager.swap_head_tail(run.run_id)
        swap_events.append(ev)
        # A second swap a moment later exercises repeated live exchange.
        time.sleep(0.05)
        if run.state == "running":
            swap_events.append(manager.swap_head_tail(run.run_id))
    except RuntimeError as exc:
        swap_error = str(exc)

    manager.wait(run, timeout=60)
    snap = run.snapshot()
    s = snap["summary"]
    swap_verified = bool(swap_events) and s["violation_count"] == 0 and \
        s["decisive_held"] == 100 and s["tie_by_accession"] == 10

    # Prove the swap actually moved the old tail job into the claimed head
    # position recorded by the worker trace.
    trace_by_jid = {p["jid"]: p for p in run.processed}
    move_proofs = []
    for ev in swap_events:
        rec = trace_by_jid.get(ev["head_after"])
        proof = rec is not None and rec["claim_pos"] == ev["cursor"]
        move_proofs.append({"event": ev["seq"], "moved_job": ev["head_after"],
                            "claim_pos": rec["claim_pos"] if rec else None,
                            "cursor": ev["cursor"], "verified": proof})
        swap_verified &= proof

    matrix_check = {
        "name": "并发(1/4/8) × 批序(原序/首尾交换/随机) 全部保持领先与藏号序且名次逐位一致",
        "ok": all_ok,
        "detail": "; ".join(f"{r['params']['concurrency']}c/{r['params']['order']}:"
                           f"{'OK' if r['ok'] else 'FAIL'}@{r['qps']}qps" for r in run_reports),
    }
    swap_check = {
        "name": "进程中交换批首批尾真实生效且不改变判定",
        "ok": swap_verified,
        "detail": f"events={len(swap_events)} error={swap_error} "
                  f"proofs={move_proofs} violations={s['violation_count']}",
    }
    return [matrix_check, swap_check], {"runs": run_reports, "swap_run": {
        "run_id": run.run_id, "events": swap_events, "proofs": move_proofs,
        "summary": {k: s[k] for k in ("qps", "wall_ms", "live_swaps",
                                     "decisive_held", "tie_by_accession",
                                     "violation_count")}}}


def run_all() -> dict:
    ds = Dataset(DATA_DIR)
    eng = NativeEngine(DATA_DIR)
    checks = check_dataset(ds)
    run_checks, run_detail = run_config_matrix(ds, eng)
    checks.extend(run_checks)

    bench = run_benchmark(eng, n_queries=240, concurrency=4, cores=4)
    checks.append({
        "name": "四核绑定下 ≥120 QPS（对 10,000 件候选）",
        "ok": bench["qps_pass"],
        "detail": f"qps={bench['qps']} (wall={bench['wall_ms']}ms, "
                  f"p95={bench['latency_ms']['p95']}ms, pinned={bench['cores_pinned']} cores)",
    })
    checks.append({
        "name": "峰值驻留 ≤ 420 MiB",
        "ok": bench["memory_pass"],
        "detail": f"peak_rss={bench['memory']['peak_rss_mib']} MiB, "
                  f"rss={bench['memory']['rss_mib']} MiB",
    })

    return {"pass": all(c["ok"] for c in checks), "checks": checks,
            "run_detail": run_detail, "benchmark": bench}


def main() -> int:
    report = run_all()
    print("=" * 78)
    print("近似同分藏品检索评测台 · 验收报告")
    print("=" * 78)
    for c in report["checks"]:
        mark = "PASS" if c["ok"] else "FAIL"
        print(f"[{mark}] {c['name']}")
        if c["detail"]:
            print(f"        {c['detail']}")
    b = report["benchmark"]
    print("-" * 78)
    print(f"性能: {b['qps']} QPS (要求 >= {b['min_qps_required']})  "
          f"并发={b['concurrency']} 绑定核数={b['cores_pinned']}  宿主机核数={b['host_cores']}")
    print(f"延迟: mean={b['latency_ms']['mean']} p50={b['latency_ms']['p50']} "
          f"p95={b['latency_ms']['p95']} p99={b['latency_ms']['p99']} ms")
    print(f"内存: peak RSS={b['memory']['peak_rss_mib']} MiB "
          f"(上限 {b['memory']['limit_mib']})  current RSS={b['memory']['rss_mib']} MiB")
    print("=" * 78)
    print("ACCEPTANCE", "PASSED" if report["pass"] else "FAILED")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
