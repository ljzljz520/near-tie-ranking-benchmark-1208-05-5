"""ctypes wrapper around the native C retrieval kernel.

The kernel is built by ``build.sh`` into ``app/native/libretrieval.so``. If
the shared library is missing the wrapper tries to build it on demand (gcc is
the only requirement).
"""
from __future__ import annotations

import ctypes
import subprocess
from array import array
from pathlib import Path

NATIVE_DIR = Path(__file__).resolve().parent / "native"
LIB_PATH = NATIVE_DIR / "libretrieval.so"
ENGINE_C = NATIVE_DIR / "engine.c"
BUILD_SH = Path(__file__).resolve().parent.parent / "build.sh"


def ensure_library() -> Path:
    if LIB_PATH.exists():
        return LIB_PATH
    if not ENGINE_C.exists():
        raise RuntimeError(f"native kernel source missing: {ENGINE_C}")
    proc = subprocess.run(["bash", str(BUILD_SH)], capture_output=True, text=True)
    if proc.returncode != 0 or not LIB_PATH.exists():
        raise RuntimeError(
            f"failed to build native retrieval kernel:\n{proc.stdout}\n{proc.stderr}")
    return LIB_PATH


class NativeEngine:
    def __init__(self, data_dir: Path | str):
        data_dir = Path(data_dir)
        lib_path = ensure_library()
        self.lib = ctypes.CDLL(str(lib_path))

        with open(data_dir / "manifest.json", encoding="utf-8") as f:
            import json
            manifest = json.load(f)
        self.N = int(manifest["catalog_size"])
        self.D = int(manifest["dims"])

        self.V = array("f")
        with open(data_dir / "vectors.f32", "rb") as f:
            self.V.frombytes(f.read())
        if len(self.V) != self.N * self.D:
            raise RuntimeError(
                f"vectors.f32 size mismatch: {len(self.V)} floats, expected {self.N * self.D}")

        self.acc = array("i")
        with open(data_dir / "acc_keys.i32", "rb") as f:
            self.acc.frombytes(f.read())
        if len(self.acc) != self.N:
            raise RuntimeError("acc_keys.i32 size mismatch")

        self._v_arr = (ctypes.c_float * len(self.V)).from_buffer(self.V)
        self._acc_arr = (ctypes.c_int * len(self.acc)).from_buffer(self.acc)
        self._v_ptr = ctypes.cast(self._v_arr, ctypes.POINTER(ctypes.c_float))
        self._acc_ptr = ctypes.cast(self._acc_arr, ctypes.POINTER(ctypes.c_int))

        self._retrieve = self.lib.eng_retrieve
        self._retrieve.argtypes = [
            ctypes.POINTER(ctypes.c_float),  # V
            ctypes.POINTER(ctypes.c_int),   # acc_key
            ctypes.c_int,                   # N
            ctypes.c_int,                   # D
            ctypes.POINTER(ctypes.c_float),  # q
            ctypes.c_int,                   # K
            ctypes.POINTER(ctypes.c_int),   # top_idx
            ctypes.POINTER(ctypes.c_float),  # top_sc
            ctypes.c_int, ctypes.c_int,    # t0, t1
            ctypes.POINTER(ctypes.c_int),   # r0
            ctypes.POINTER(ctypes.c_int),   # r1
            ctypes.POINTER(ctypes.c_float),  # s0
            ctypes.POINTER(ctypes.c_float),  # s1
        ]
        self._retrieve.restype = None
        self.version = int(self.lib.eng_version())

    def retrieve(self, q: array, t0: int, t1: int, k: int = 10) -> dict:
        """Run one query over all N candidates.

        ``q`` is an ``array('f')`` of length D. Returns top-K rows/scores and
        the ranks/scores of the two target rows.
        """
        if len(q) != self.D:
            raise ValueError(f"query dim {len(q)} != engine dim {self.D}")
        q_arr = (ctypes.c_float * self.D).from_buffer(q)
        q_ptr = ctypes.cast(q_arr, ctypes.POINTER(ctypes.c_float))

        top_idx = (ctypes.c_int * k)()
        top_sc = (ctypes.c_float * k)()
        r0 = ctypes.c_int(-1)
        r1 = ctypes.c_int(-1)
        s0 = ctypes.c_float(0.0)
        s1 = ctypes.c_float(0.0)

        self._retrieve(
            self._v_ptr, self._acc_ptr, self.N, self.D, q_ptr, k,
            top_idx, top_sc, t0, t1,
            ctypes.byref(r0), ctypes.byref(r1),
            ctypes.byref(s0), ctypes.byref(s1),
        )
        return {
            "top_idx": [int(top_idx[i]) for i in range(k)],
            "top_sc": [float(top_sc[i]) for i in range(k)],
            "rank0": int(r0.value),
            "rank1": int(r1.value),
            "score0": float(s0.value),
            "score1": float(s1.value),
        }
