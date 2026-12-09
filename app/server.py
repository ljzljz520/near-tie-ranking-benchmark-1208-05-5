"""Stdlib-only HTTP server for the near-tie retrieval evaluation bench.

Run:  python3 -m app.server [--host 0.0.0.0] [--port 8080]
Env:  HOST, PORT.
"""
from __future__ import annotations

import argparse
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .benchmark import memory_snapshot, run_benchmark
from .data import DEFAULT_DATA_DIR, Dataset
from .engine import NativeEngine
from .evaluator import RunManager

STATIC_DIR = Path(__file__).resolve().parent / "static"
STARTED_AT = time.time()

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".ico": "image/x-icon",
}


class BenchServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, addr, handler, ctx):
        super().__init__(addr, handler)
        self.ctx = ctx


class Handler(BaseHTTPRequestHandler):
    server: BenchServer

    def log_message(self, fmt: str, *args) -> None:  # concise access log
        try:
            print(f"[{time.strftime('%H:%M:%S')}] {self.address_string()} {fmt % args}")
        except Exception:
            pass

    # -- helpers -----------------------------------------------------------
    def _send_json(self, obj, status: int = 200) -> None:
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _send_static(self, rel: str) -> None:
        if rel == "" or rel == "/":
            rel = "index.html"
        path = (STATIC_DIR / rel).resolve()
        try:
            path.relative_to(STATIC_DIR.resolve())
        except ValueError:
            self._send_json({"error": "forbidden"}, 403)
            return
        if not path.is_file():
            self._send_json({"error": "not found", "path": rel}, 404)
            return
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", CONTENT_TYPES.get(path.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        if path.suffix in (".html", ".js", ".css"):
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            return {}
        return payload if isinstance(payload, dict) else {}

    def _query(self) -> dict:
        return {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}

    # -- routing -----------------------------------------------------------
    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        q = self._query()
        ctx = self.server.ctx
        try:
            if path == "/api/health":
                self._send_json(self._health(ctx))
            elif path == "/api/cases":
                self._send_json(self._cases_list(ctx, q))
            elif path.startswith("/api/cases/"):
                cid = path[len("/api/cases/"):]
                case = ctx["dataset"].case_by_id.get(cid)
                if case is None:
                    self._send_json({"error": "case not found", "case_id": cid}, 404)
                else:
                    self._send_json(self._case_detail(ctx, case))
            elif path == "/api/catalog":
                self._send_json(self._catalog(ctx, q))
            elif path == "/api/runs":
                self._send_json({"runs": ctx["manager"].list_summaries()})
            elif path.startswith("/api/runs/"):
                rid = path[len("/api/runs/"):]
                run = ctx["manager"].get(rid)
                if run is None:
                    self._send_json({"error": "run not found", "run_id": rid}, 404)
                else:
                    self._send_json(run.snapshot())
            elif path == "/api/metrics":
                self._send_json({
                    "uptime_s": round(time.time() - STARTED_AT, 1),
                    "threads": threading.active_count(),
                    "runs_kept": len(ctx["manager"].runs),
                    "memory": memory_snapshot(),
                    "host_cores": os.cpu_count(),
                })
            elif path.startswith("/static/"):
                self._send_static(path[len("/static/"):])
            elif path == "/" or path == "/index.html":
                self._send_static("index.html")
            elif path == "/favicon.ico":
                self._send_static("favicon.svg")
            else:
                self._send_json({"error": "not found", "path": path}, 404)
        except Exception as exc:  # noqa: BLE001
            self._send_json({"error": "internal error", "detail": repr(exc)}, 500)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        body = self._read_json_body()
        ctx = self.server.ctx
        try:
            if path == "/api/runs":
                run = ctx["manager"].start(body)
                self._send_json(run.snapshot(), 201)
            elif path.startswith("/api/runs/") and path.endswith("/swap"):
                rid = path[len("/api/runs/"):-len("/swap")]
                try:
                    event = ctx["manager"].swap_head_tail(rid)
                except KeyError:
                    self._send_json({"error": "run not found", "run_id": rid}, 404)
                    return
                except RuntimeError as exc:
                    self._send_json({"error": str(exc)}, 409)
                    return
                self._send_json({"ok": True, "event": event})
            elif path == "/api/evaluate":
                run = ctx["manager"].start(body)
                ctx["manager"].wait(run, timeout=60)
                self._send_json(run.snapshot())
            elif path == "/api/benchmark":
                result = run_benchmark(
                    ctx["engine"],
                    n_queries=int(body.get("queries", 240)),
                    concurrency=int(body.get("concurrency", 4)),
                    cores=body.get("cores", 4),
                )
                self._send_json(result)
            else:
                self._send_json({"error": "not found", "path": path}, 404)
        except Exception as exc:  # noqa: BLE001
            self._send_json({"error": "internal error", "detail": repr(exc)}, 500)

    # -- payload builders --------------------------------------------------
    @staticmethod
    def _fingerprint(engine, row: int, bins: int = 48) -> list[float]:
        fp = []
        for b in range(bins):
            lo = b * engine.D // bins
            hi = (b + 1) * engine.D // bins
            peak = 0.0
            base = row * engine.D
            for d in range(lo, hi):
                v = abs(engine.V[base + d])
                if v > peak:
                    peak = v
            fp.append(round(peak, 4))
        return fp

    def _case_detail(self, ctx, case: dict) -> dict:
        ds, eng = ctx["dataset"], ctx["engine"]
        detail = dict(case)
        enriched_top = []
        for t in case.get("ref_top10", []):
            it = ds.item_by_row[t["row"]]
            enriched_top.append({
                **t,
                "name": it["name"], "accession": it["accession"],
                "category": it["category"], "art": it["art"],
            })
        detail["ref_top10"] = enriched_top
        detail["fp_left"] = self._fingerprint(eng, case["left"]["row"])
        detail["fp_right"] = self._fingerprint(eng, case["right"]["row"])
        return detail

    @staticmethod
    def _health(ctx) -> dict:
        ds = ctx["dataset"]
        return {
            "service": "near-tie-collectible-retrieval-bench",
            "status": "ok",
            "python": os.sys.version.split()[0],
            "host_cores": os.cpu_count(),
            "data_dir": str(ds.data_dir),
            "catalog_size": ds.N,
            "dims": ds.D,
            "cases_total": len(ds.cases),
            "decisive_pairs": ds.manifest["decisive_pairs"],
            "tie_pairs": ds.manifest["tie_pairs"],
            "cup_case_id": ds.manifest["cup_case_id"],
            "cup_gap": ds.manifest["cup_gap"],
            "engine": {"kind": "c-ctypes", "version": ctx["engine"].version,
                       "library": str(ctx["engine"].lib._name)},
            "thresholds": ds.manifest["thresholds"],
            "memory": memory_snapshot(),
        }

    @staticmethod
    def _cases_list(ctx, q: dict) -> dict:
        ds = ctx["dataset"]
        filt = q.get("filter", "all")
        search = q.get("q", "").strip().lower()
        items = []
        for c in ds.cases:
            if filt == "decisive" and c["kind"] != "decisive":
                continue
            if filt == "tie" and c["kind"] != "tie":
                continue
            if filt == "cup" and c["case_id"] != ds.manifest["cup_case_id"]:
                continue
            hay = f"{c['title']} {c['left']['name']} {c['right']['name']} " \
                  f"{c['left']['accession']} {c['right']['accession']} {c['case_id']}".lower()
            if search and search not in hay:
                continue
            items.append({
                "case_id": c["case_id"],
                "kind": c["kind"],
                "featured": bool(c.get("featured")),
                "title": c["title"],
                "gap_ref": c["gap_ref"],
                "leader": c["leader"],
                "tie_winner_side": c.get("tie_winner_side"),
                "left": {"item_id": c["left"]["id"], "name": c["left"]["name"],
                         "accession": c["left"]["accession"], "category": c["left"]["category"],
                         "museum": c["left"]["museum"], "dynasty": c["left"]["dynasty"],
                         "art": c["left"]["art"]},
                "right": {"item_id": c["right"]["id"], "name": c["right"]["name"],
                          "accession": c["right"]["accession"], "category": c["right"]["category"],
                          "museum": c["right"]["museum"], "dynasty": c["right"]["dynasty"],
                          "art": c["right"]["art"]},
            })
        return {"total": len(items), "items": items}

    @staticmethod
    def _catalog(ctx, q: dict) -> dict:
        ds = ctx["dataset"]
        try:
            limit = min(200, max(1, int(q.get("limit", "50"))))
            offset = max(0, int(q.get("offset", "0")))
        except ValueError:
            limit, offset = 50, 0
        category = q.get("category", "").strip()
        search = q.get("q", "").strip().lower()
        rows = ds.catalog
        if category:
            rows = [it for it in rows if it["category"] == category]
        if search:
            rows = [it for it in rows
                    if search in it["name"].lower() or search in it["accession"].lower()]
        page = rows[offset:offset + limit]
        return {"total": len(rows), "limit": limit, "offset": offset, "items": page}


def main() -> None:
    parser = argparse.ArgumentParser(description="Near-tie retrieval bench server")
    parser.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR))
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    if not (data_dir / "manifest.json").exists():
        print("dataset missing; generating ...")
        from .data_gen import build
        build()

    ds = Dataset(data_dir)
    eng = NativeEngine(data_dir)
    manager = RunManager(ds, eng)
    ctx = {"dataset": ds, "engine": eng, "manager": manager}

    httpd = BenchServer((args.host, args.port), Handler, ctx)
    print(f"近同分藏品检索评测台 listening on http://{args.host}:{args.port}")
    print(f"  catalog={ds.N} cases={len(ds.cases)} engine=N={eng.N} D={eng.D}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nshutting down ...")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
