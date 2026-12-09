"""Deterministic dataset generation for the near-tie retrieval bench.

Builds, under ``data/``:
  * ``vectors.f32``   : N x D row-major float32 embedding matrix (engine path)
  * ``acc_keys.i32``  : N int32 public-accession sort keys (row order)
  * ``catalog.json``  : 10,000 artefact records (metadata + procedural art params)
  * ``cases.json``    : 110 controlled duel cases (100 decisive + 10 exact ties)
  * ``manifest.json`` : dimensions, counts and acceptance thresholds

Controlled-score construction
-----------------------------
Case ``ci`` owns private coordinate block ``(2*ci, 2*ci+1)``. Its probe is a
one-hot unit vector on coordinate ``2*ci``. The two contender vectors place
their designed reference scores ``s`` on that axis and a symmetric orthogonal
component on ``2*ci+1``, so their float64 reference similarities to the probe
are exactly the designed values while every other case's vectors are
orthogonal. Filler embeddings are random unit vectors whose largest coordinate
on any probe axis is ~0.25, far below the >= 0.90 contender scores.
"""
from __future__ import annotations

import array
import json
import math
import random
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"

SEED = 20261209
N = 10_000
D = 256
N_DECISIVE = 100          # includes the 0.0003 porcelain-cup pair (ci = 0)
N_TIE = 10
N_CASES = N_DECISIVE + N_TIE
SPECIAL_ROWS = 2 * N_CASES  # 220

CUP_GAP = 0.0003
CUP_HI = 0.9997
CUP_LO = 0.9994

# (museum display name, accession code) — every code is exactly 3 letters so
# the fixed-width accession string sorts lexicographically by museum/category.
MUSEUMS = [
    ("故宫博物院", "GGB"),
    ("中国国家博物馆", "NMC"),
    ("上海博物馆", "SHM"),
    ("南京博物院", "NJM"),
    ("浙江省博物馆", "ZJM"),
    ("景德镇中国陶瓷博物馆", "JDT"),
    ("陕西历史博物馆", "SXM"),
    ("河南博物院", "HNM"),
    ("苏州博物馆", "SZM"),
    ("四川博物院", "SCM"),
]
MUSEUM_BY_CODE = {code: name for name, code in MUSEUMS}

DYNASTIES = ["北宋", "南宋", "元", "明早期", "明永乐", "明宣德", "清康熙", "清雍正", "清乾隆", "民国"]

# Pair blueprints for the 99 non-cup decisive pairs and the 10 tie pairs.
# Each blueprint describes two near-competing artefacts of one category.
BLUEPRINTS = [
    dict(mcode="JDT", cat="瓷器", ccode="POR", kind="cup",
         ga="建窑兔毫釉", gb="建窑油滴釉", shape="瓷盏",
         motifs=["", "盏心", "曜变斑"], motif_key="tenmoku",
         pa=("#3a2a22", "#8a6a4f"), pb=("#241d1a", "#c9a86a")),
    dict(mcode="ZJM", cat="瓷器", ccode="POR", kind="cup",
         ga="龙泉窑粉青釉", gb="龙泉窑豆青釉", shape="莲瓣瓷盏",
         motifs=["莲瓣纹", "素面", "缠枝莲纹"], motif_key="lotus",
         pa=("#93c2b1", "#e7f2ec"), pb=("#7fb39c", "#dcebe3")),
    dict(mcode="GGB", cat="瓷器", ccode="POR", kind="vase",
         ga="景德镇窑青花", gb="景德镇窑青花", shape="缠枝莲纹梅瓶",
         motifs=["缠枝莲", "缠枝牡丹", "云龙"], motif_key="bluefloral",
         pa=("#2f5d9e", "#eef3fa"), pb=("#274f8a", "#e9f0f8")),
    dict(mcode="NMC", cat="瓷器", ccode="POR", kind="bowl",
         ga="定窑白釉刻花", gb="定窑白釉印花", shape="瓷碗",
         motifs=["莲纹", "游鱼", "花卉"], motif_key="ding",
         pa=("#e8e2d2", "#ffffff"), pb=("#ddd5c0", "#fbf7ec")),
    dict(mcode="SXM", cat="瓷器", ccode="POR", kind="plate",
         ga="钧窑玫瑰紫釉", gb="钧窑天青釉", shape="瓷盘",
         motifs=["窑变斑", "素面", "出戟"], motif_key="jun",
         pa=("#8e4a6b", "#d9a7c0"), pb=("#7fa8c9", "#dcebf5")),
    dict(mcode="HNM", cat="瓷器", ccode="POR", kind="pot",
         ga="磁州窑白地黑花", gb="磁州窑白地褐花", shape="瓷壶",
         motifs=["婴戏", "花卉", "题诗"], motif_key="cizhou",
         pa=("#2b2b2b", "#f2ead8"), pb=("#6b4a2b", "#f0e6d2")),
    dict(mcode="SZM", cat="瓷器", ccode="POR", kind="vase",
         ga="德化窑甜白釉", gb="德化窑青白釉", shape="玉壶春瓶",
         motifs=["素面", "刻花", "暗刻缠枝"], motif_key="dehua",
         pa=("#f4f1e6", "#ffffff"), pb=("#d8e6e2", "#f4faf7")),
    dict(mcode="GGB", cat="瓷器", ccode="POR", kind="vase",
         ga="雍正粉彩", gb="雍正粉彩", shape="牡丹纹瓷尊",
         motifs=["过枝牡丹", "花鸟", "八桃"], motif_key="famille",
         pa=("#d96a86", "#fbe9ee"), pb=("#c98a3e", "#f8ecd6")),
    dict(mcode="SHM", cat="书画", ccode="PNT", kind="scroll",
         ga="水墨", gb="浅绛", shape="山水图轴",
         motifs=["溪山行旅", "云山叠翠", "秋山问道"], motif_key="landscape",
         pa=("#33404a", "#e9e4d6"), pb=("#7a8b6f", "#ece5d2")),
    dict(mcode="NJM", cat="书画", ccode="PNT", kind="scroll",
         ga="水墨", gb="青绿", shape="云山图轴",
         motifs=["烟江叠嶂", "春山晴霭", "云山观瀑"], motif_key="landscape2",
         pa=("#2c3540", "#eae5d5"), pb=("#4f7d6b", "#e7e3cf")),
    dict(mcode="GGB", cat="书画", ccode="PNT", kind="scroll",
         ga="墨笔", gb="墨笔", shape="竹石图轴",
         motifs=["墨竹", "枯木竹石", "兰竹"], motif_key="bamboo",
         pa=("#26302b", "#ece7d8"), pb=("#3a4a40", "#e6e1d0")),
    dict(mcode="SCM", cat="书画", ccode="PNT", kind="scroll",
         ga="行书", gb="草书", shape="书卷",
         motifs=["赤壁赋", "兰亭序", "蜀素帖"], motif_key="calligraphy",
         pa=("#222222", "#f0ead9"), pb=("#1a1a1a", "#efe8d4")),
    dict(mcode="ZJM", cat="书画", ccode="PNT", kind="scroll",
         ga="设色", gb="水墨", shape="花鸟图轴",
         motifs=["荷花翠鸟", "芙蓉鸳鸯", "梅雀"], motif_key="birdflower",
         pa=("#b4503a", "#f2ead6"), pb=("#33404a", "#ece6d4")),
    dict(mcode="SHM", cat="玉器", ccode="JAD", kind="jadebi",
         ga="青玉", gb="白玉", shape="谷纹玉璧",
         motifs=["谷纹", "蒲纹", "乳丁纹"], motif_key="bi",
         pa=("#7fa08a", "#d7e6dc"), pb=("#e6e2d2", "#fbf8ee")),
    dict(mcode="NJM", cat="玉器", ccode="JAD", kind="cong",
         ga="良渚青玉", gb="良渚鸡骨白", shape="神人兽面纹玉琮",
         motifs=["神人兽面", "简化兽面", "弦纹"], motif_key="cong",
         pa=("#6f8f7a", "#cfe0d4"), pb=("#d8d2c0", "#f4efe2")),
    dict(mcode="SXM", cat="玉器", ccode="JAD", kind="pendant",
         ga="和田青白玉", gb="和田白玉", shape="龙凤纹玉佩",
         motifs=["龙凤", "蟠螭", "云纹"], motif_key="pendant",
         pa=("#9db8a6", "#e4efe8"), pb=("#ece7d6", "#fdfaf0")),
    dict(mcode="HNM", cat="青铜器", ccode="BRZ", kind="ding",
         ga="青铜", gb="青铜", shape="兽面纹鼎",
         motifs=["兽面纹", "饕餮纹", "云雷纹地"], motif_key="ding",
         pa=("#5e7a63", "#a9b89a"), pb=("#4d6b58", "#93a88c")),
    dict(mcode="GGB", cat="青铜器", ccode="BRZ", kind="gui",
         ga="青铜", gb="青铜", shape="青铜簋",
         motifs=["夔龙纹", "兽面纹", "瓦棱纹"], motif_key="gui",
         pa=("#66795f", "#aeb99c"), pb=("#556b52", "#9dab90")),
    dict(mcode="SXM", cat="青铜器", ccode="BRZ", kind="zun",
         ga="青铜", gb="青铜", shape="羊首铜尊",
         motifs=["羊首", "兽面", "蕉叶纹"], motif_key="zun",
         pa=("#5c7460", "#a6b596"), pb=("#4a6350", "#8fa688")),
    dict(mcode="GGB", cat="漆器", ccode="LAC", kind="lacquerbox",
         ga="剔红", gb="剔黑", shape="花卉纹漆盒",
         motifs=["牡丹", "莲纹", "云纹"], motif_key="lacquer",
         pa=("#a83226", "#e08a72"), pb=("#232323", "#6b6b6b")),
    dict(mcode="SZM", cat="漆器", ccode="LAC", kind="tray",
         ga="螺钿黑漆", gb="螺钿朱漆", shape="螺钿漆盘",
         motifs=["庭院人物", "花鸟", "楼阁"], motif_key="motherpearl",
         pa=("#1f2a33", "#8fb6c9"), pb=("#7d241c", "#d9b38c")),
]

# Categories used for the 9780 filler records.
FILLER_CATEGORIES = [
    ("瓷器", "POR", ["cup", "vase", "bowl", "plate", "pot"], 0.42),
    ("书画", "PNT", ["scroll"], 0.20),
    ("玉器", "JAD", ["jadebi", "cong", "pendant"], 0.14),
    ("青铜器", "BRZ", ["ding", "gui", "zun"], 0.13),
    ("漆器", "LAC", ["lacquerbox", "tray"], 0.11),
]

FILLER_NAME_PARTS = {
    "POR": {
        "glaze": ["汝窑天青釉", "官窑灰青釉", "哥窑米黄釉", "定窑白釉", "钧窑月白釉",
                  "龙泉窑青釉", "景德镇窑青白釉", "景德镇窑青花", "景德镇窑釉里红",
                  "耀州窑青釉", "磁州窑白釉", "建窑黑釉", "德化窑白釉", "长沙窑铜红釉"],
        "motif": ["", "刻花", "印花", "划花", "缠枝莲纹", "缠枝牡丹纹", "云龙纹", "莲瓣纹",
                  "婴戏纹", "花鸟纹", "海水纹", "素面"],
        "shape": ["瓷盏", "瓷杯", "瓷碗", "瓷盘", "瓷瓶", "梅瓶", "玉壶春瓶", "瓷尊", "瓷罐", "瓷壶", "笔筒", "瓷炉"],
    },
    "PNT": {
        "subject": ["溪山行旅", "云山叠翠", "秋山问道", "烟江叠嶂", "松林观瀑", "寒林平野",
                    "江村渔隐", "春山游骑", "墨竹", "墨梅", "兰石", "荷花", "芦雁", "奔马"],
        "style": ["水墨", "浅绛", "青绿设色", "白描", "泼墨"],
        "form": ["图轴", "图卷", "册页", "立轴"],
    },
    "JAD": {
        "material": ["青玉", "白玉", "碧玉", "黄玉", "墨玉", "青白玉", "岫岩玉", "独山玉"],
        "motif": ["谷纹", "蒲纹", "云纹", "龙纹", "凤纹", "蟠螭纹", "兽面纹", "素面"],
        "shape": ["玉璧", "玉琮", "玉佩", "玉璜", "玉环", "玉玦", "玉带钩", "玉勒子"],
    },
    "BRZ": {
        "motif": ["兽面纹", "饕餮纹", "夔龙纹", "凤鸟纹", "云雷纹", "蕉叶纹", "弦纹", "素面"],
        "shape": ["鼎", "簋", "尊", "卣", "爵", "觚", "盘", "钟", "簠", "豆"],
    },
    "LAC": {
        "technique": ["剔红", "剔黑", "剔彩", "螺钿", "描金", "戗金", "素髹", "犀皮"],
        "motif": ["花卉纹", "云纹", "龙凤纹", "山水人物", "花鸟纹", "缠枝纹", "素面"],
        "shape": ["漆盒", "漆盘", "漆奁", "漆箱", "漆碗", "漆盘"],
    },
}

PALETTES = {
    "cup": [("#8fb8c9", "#e3eef2"), ("#93c2b1", "#e7f2ec"), ("#c9a86a", "#f3e6c8"),
            ("#3a2a22", "#8a6a4f"), ("#e8e2d2", "#ffffff"), ("#7fa8c9", "#dcebf5")],
    "vase": [("#2f5d9e", "#eef3fa"), ("#d96a86", "#fbe9ee"), ("#f4f1e6", "#ffffff"),
             ("#93c2b1", "#e7f2ec"), ("#8e4a6b", "#d9a7c0")],
    "bowl": [("#e8e2d2", "#ffffff"), ("#7fb39c", "#dcebe3"), ("#2b2b2b", "#f2ead8"),
             ("#7fa8c9", "#dcebf5")],
    "plate": [("#8e4a6b", "#d9a7c0"), ("#7fa8c9", "#dcebf5"), ("#1f2a33", "#8fb6c9"),
              ("#e8e2d2", "#ffffff")],
    "pot": [("#2b2b2b", "#f2ead8"), ("#6b4a2b", "#f0e6d2"), ("#2f5d9e", "#eef3fa")],
    "scroll": [("#33404a", "#e9e4d6"), ("#7a8b6f", "#ece5d2"), ("#4f7d6b", "#e7e3cf"),
               ("#b4503a", "#f2ead6"), ("#26302b", "#ece7d8")],
    "jadebi": [("#7fa08a", "#d7e6dc"), ("#e6e2d2", "#fbf8ee"), ("#6f8f7a", "#cfe0d4"),
               ("#9db8a6", "#e4efe8")],
    "cong": [("#6f8f7a", "#cfe0d4"), ("#d8d2c0", "#f4efe2"), ("#7fa08a", "#d7e6dc")],
    "pendant": [("#9db8a6", "#e4efe8"), ("#ece7d6", "#fdfaf0"), ("#8fb0a0", "#dcebe2")],
    "ding": [("#5e7a63", "#a9b89a"), ("#4d6b58", "#93a88c"), ("#66795f", "#aeb99c")],
    "gui": [("#66795f", "#aeb99c"), ("#556b52", "#9dab90")],
    "zun": [("#5c7460", "#a6b596"), ("#4a6350", "#8fa688")],
    "lacquerbox": [("#a83226", "#e08a72"), ("#232323", "#6b6b6b"), ("#7d241c", "#d9b38c")],
    "tray": [("#1f2a33", "#8fb6c9"), ("#7d241c", "#d9b38c"), ("#a83226", "#e08a72")],
}


def art_spec(kind: str, palette: tuple[str, str], motif: str, seed: int) -> dict:
    return {"kind": kind, "p": [palette[0], palette[1]], "motif": motif, "seed": int(seed)}


def normalize_row(v: array.array, start: int, length: int = D) -> float:
    norm = math.sqrt(sum(v[start + d] * v[start + d] for d in range(length)))
    if norm == 0.0:
        return 0.0
    inv = 1.0 / norm
    for d in range(length):
        v[start + d] *= inv
    return norm


def build() -> None:
    t0 = time.perf_counter()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    rng = random.Random(SEED)

    catalog: list[dict] = [None] * N  # type: ignore[list-item]
    V = array.array("d", [0.0]) * (N * D)

    def make_item(row: int, accession: str, name: str, dynasty: str, museum: str,
                  mcode: str, category: str, ccode: str, art: dict,
                  material: str = "") -> dict:
        item = {
            "id": f"IT-{row:05d}",
            "row": row,
            "accession": accession,
            "acc_key": -1,
            "name": name,
            "dynasty": dynasty,
            "category": category,
            "museum": museum,
            "mcode": mcode,
            "ccode": ccode,
            "material": material,
            "art": art,
        }
        catalog[row] = item
        return item

    cases: list[dict] = []

    def put_special_vector(row: int, axis: int, score: float, orth_sign: int) -> None:
        base = row * D
        orth = math.sqrt(max(0.0, 1.0 - score * score))
        V[base + axis] = score
        V[base + axis + 1] = orth_sign * orth

    # ---- ci = 0 : the featured 0.0003 porcelain-cup pair -------------------
    cup_left_art = art_spec("cup", ("#8FC3B0", "#E4F1EB"), "lotus", 1001)
    cup_right_art = art_spec("cup", ("#4C8A72", "#C9DFD4"), "lotus", 1002)
    cup_left = make_item(
        0, "ZJM.POR.900000", "南宋龙泉窑粉青釉莲瓣纹瓷盏", "南宋",
        MUSEUM_BY_CODE["ZJM"], "ZJM", "瓷器", "POR", cup_left_art, "龙泉青瓷")
    cup_right = make_item(
        1, "ZJM.POR.900001", "南宋龙泉窑梅子青釉莲瓣纹瓷盏", "南宋",
        MUSEUM_BY_CODE["ZJM"], "ZJM", "瓷器", "POR", cup_right_art, "龙泉青瓷")
    put_special_vector(0, 0, CUP_HI, +1)
    put_special_vector(1, 0, CUP_LO, -1)
    cases.append({
        "case_id": "CASE-CUP-000", "ci": 0, "kind": "decisive", "featured": True,
        "title": "龙泉双盏 · 仅差 0.0003 的临界分差",
        "summary": "两件同窑同型瓷盏，高精度参考分相差 0.0003；用于检验浮点排序、并发与批序扰动下真领先者是否稳定。",
        "query_axis": 0,
        "left": cup_left, "right": cup_right,
        "nominal_gap": CUP_GAP,
        "nominal_leader": "left",
    })

    # ---- ci = 1..99 : decisive pairs with randomized clear margins ---------
    for ci in range(1, N_DECISIVE):
        bp = BLUEPRINTS[(ci - 1) % len(BLUEPRINTS)]
        variant = (ci - 1) // len(BLUEPRINTS)
        epoch = DYNASTIES[(ci + variant) % len(DYNASTIES)]
        motif = bp["motifs"][ci % len(bp["motifs"])]
        motif_disp = motif if motif else "素面"
        name_a = f"{epoch}{bp['ga']}{motif_disp}{bp['shape']}"
        name_b = f"{epoch}{bp['gb']}{motif_disp}{bp['shape']}"
        museum = MUSEUM_BY_CODE[bp["mcode"]]

        gap = round(0.0006 + rng.random() ** 1.6 * 0.035, 4)  # >= 0.0006
        hi = round(rng.uniform(0.955, 0.992), 6)
        lo = round(hi - gap, 6)
        leader_side = "left" if rng.random() < 0.5 else "right"
        s_left = hi if leader_side == "left" else lo
        s_right = lo if leader_side == "left" else hi

        row_l, row_r = 2 * ci, 2 * ci + 1
        acc_l = f"{bp['mcode']}.{bp['ccode']}.{900000 + row_l:06d}"
        acc_r = f"{bp['mcode']}.{bp['ccode']}.{900000 + row_r:06d}"
        art_a = art_spec(bp["kind"], bp["pa"], bp["motif_key"], 2000 + ci * 2)
        art_b = art_spec(bp["kind"], bp["pb"], bp["motif_key"], 2000 + ci * 2 + 1)
        item_l = make_item(row_l, acc_l, name_a, epoch, museum, bp["mcode"],
                            bp["cat"], bp["ccode"], art_a)
        item_r = make_item(row_r, acc_r, name_b, epoch, museum, bp["mcode"],
                            bp["cat"], bp["ccode"], art_b)
        put_special_vector(row_l, 2 * ci, s_left, +1 if ci % 2 == 0 else -1)
        put_special_vector(row_r, 2 * ci, s_right, -1 if ci % 2 == 0 else +1)
        cases.append({
            "case_id": f"CASE-D{ci:03d}", "ci": ci, "kind": "decisive", "featured": False,
            "title": f"{bp['cat']}近似对 · 分差 {gap:.4f}",
            "summary": f"同型双品受控分差 {gap:.4f}，真领先方由 float64 参考评分裁定。",
            "query_axis": 2 * ci,
            "left": item_l, "right": item_r,
            "nominal_gap": gap,
            "nominal_leader": leader_side,
        })

    # ---- ci = 100..109 : ten exactly-equal-score pairs ---------------------
    for ti in range(N_TIE):
        ci = N_DECISIVE + ti
        bp = BLUEPRINTS[(ti * 3 + 5) % len(BLUEPRINTS)]
        epoch = DYNASTIES[(ti + 3) % len(DYNASTIES)]
        motif = bp["motifs"][ti % len(bp["motifs"])] or "素面"
        name_a = f"{epoch}{bp['ga']}{motif}{bp['shape']}（甲）"
        name_b = f"{epoch}{bp['gb']}{motif}{bp['shape']}（乙）"
        museum = MUSEUM_BY_CODE[bp["mcode"]]
        score = round(rng.uniform(0.965, 0.992), 6)

        row_l, row_r = 2 * ci, 2 * ci + 1  # 200+2ti (left), 201+2ti (right)
        # Deliberately give the LEFT card the larger accession number and the
        # RIGHT card the smaller one, so the accession rule (not card order)
        # decides the tie ranking.
        acc_r = f"{bp['mcode']}.{bp['ccode']}.{910001 + ti * 2:06d}"
        acc_l = f"{bp['mcode']}.{bp['ccode']}.{910002 + ti * 2:06d}"
        art_a = art_spec(bp["kind"], bp["pa"], bp["motif_key"], 3000 + ti * 2)
        art_b = art_spec(bp["kind"], bp["pb"], bp["motif_key"], 3000 + ti * 2 + 1)
        item_l = make_item(row_l, acc_l, name_a, epoch, museum, bp["mcode"],
                            bp["cat"], bp["ccode"], art_a)
        item_r = make_item(row_r, acc_r, name_b, epoch, museum, bp["mcode"],
                            bp["cat"], bp["ccode"], art_b)
        put_special_vector(row_l, 2 * ci, score, +1)
        put_special_vector(row_r, 2 * ci, score, -1)
        cases.append({
            "case_id": f"CASE-T{ti + 1:02d}", "ci": ci, "kind": "tie", "featured": False,
            "title": f"完全等分样本 T{ti + 1:02d} · {bp['cat']} {bp['shape']}",
            "summary": "两件向量在探针方向上的投影完全相同（float64/float32 均逐位相等），并列名次按公开藏号升序裁定。",
            "query_axis": 2 * ci,
            "left": item_l, "right": item_r,
            "nominal_gap": 0.0,
            "nominal_leader": "tie",
        })

    # ---- normalize the 220 special rows ------------------------------------
    for row in range(SPECIAL_ROWS):
        normalize_row(V, row * D)

    # Force exact tie equality after normalization (same designed axis value
    # and symmetric orthogonal components yield identical scaling anyway).
    for ti in range(N_TIE):
        ci = N_DECISIVE + ti
        row_l, row_r = 2 * ci, 2 * ci + 1
        V[row_r * D + 2 * ci] = V[row_l * D + 2 * ci]

    # ---- 9,780 filler candidates ------------------------------------------
    filler_counters: dict[tuple[str, str], int] = {}
    for row in range(SPECIAL_ROWS, N):
        roll = rng.random()
        acc = 0.0
        for cat, ccode, kinds, weight in FILLER_CATEGORIES:
            acc += weight
            if roll <= acc:
                break
        kind = kinds[rng.randrange(len(kinds))]
        mname, mcode = MUSEUMS[rng.randrange(len(MUSEUMS))]
        dynasty = DYNASTIES[rng.randrange(len(DYNASTIES))]
        parts = FILLER_NAME_PARTS[ccode]
        if ccode == "POR":
            name = f"{dynasty}{rng.choice(parts['glaze'])}{rng.choice(parts['motif'])}{rng.choice(parts['shape'])}"
        elif ccode == "PNT":
            name = f"{dynasty}{rng.choice(parts['style'])}{rng.choice(parts['subject'])}{rng.choice(parts['form'])}"
        elif ccode == "JAD":
            name = f"{rng.choice(parts['material'])}{rng.choice(parts['motif'])}{rng.choice(parts['shape'])}"
        elif ccode == "BRZ":
            name = f"{dynasty}{rng.choice(parts['motif'])}{rng.choice(parts['shape'])}"
        else:
            name = f"{rng.choice(parts['technique'])}{rng.choice(parts['motif'])}{rng.choice(parts['shape'])}"
        palette = PALETTES[kind][rng.randrange(len(PALETTES[kind]))]
        art = art_spec(kind, palette, f"seed-{row}", 5000 + row)
        counter_key = (mcode, ccode)
        seq = filler_counters.get(counter_key, 0) + 1
        filler_counters[counter_key] = seq
        accession = f"{mcode}.{ccode}.{seq:06d}"
        make_item(row, accession, name, dynasty, mname, mcode, cat, ccode, art)

        base = row * D
        for d in range(D):
            V[base + d] = rng.gauss(0.0, 1.0)
        normalize_row(V, base)

    # ---- public accession sort keys (lexicographic order of 藏号) ---------
    accessions = [it["accession"] for it in catalog]
    assert len(set(accessions)) == N, "accession numbers must be unique"
    acc_order = sorted(range(N), key=lambda r: accessions[r])
    acc_key_by_row = [0] * N
    for key, row in enumerate(acc_order):
        catalog[row]["acc_key"] = key
    acc_keys = array.array("i", (catalog[r]["acc_key"] for r in range(N)))

    # ---- high-precision (float64) reference rankings per case -------------
    for case in cases:
        axis = case["query_axis"]
        scored = [(V[r * D + axis], catalog[r]["acc_key"], r) for r in range(N)]
        scored.sort(key=lambda t: (-t[0], t[1], t[2]))
        ref_top10 = [{"row": r, "score": s, "item_id": catalog[r]["id"]}
                     for s, _k, r in scored[:10]]
        rank_of = {r: p + 1 for p, (_s, _k, r) in enumerate(scored)}
        lrow, rrow = case["left"]["row"], case["right"]["row"]
        sl = V[lrow * D + axis]
        sr = V[rrow * D + axis]
        case["ref_left_score"] = sl
        case["ref_right_score"] = sr
        case["ref_left_rank"] = rank_of[lrow]
        case["ref_right_rank"] = rank_of[rrow]
        case["ref_top10"] = ref_top10
        gap = sl - sr
        case["gap_ref"] = round(abs(gap), 12)
        case["gap_signed_left_minus_right"] = gap
        if case["kind"] == "tie":
            case["leader"] = "tie"
            case["tie_winner_side"] = "left" if catalog[lrow]["acc_key"] < catalog[rrow]["acc_key"] else "right"
            assert sl == sr, "tie pair reference scores must be exactly equal"
            assert case["ref_left_rank"] in (1, 2) and case["ref_right_rank"] in (1, 2)
            assert case["ref_left_rank"] != case["ref_right_rank"]
        else:
            case["leader"] = "left" if sl > sr else "right"
            case["tie_winner_side"] = None
            assert abs(gap) >= (CUP_GAP - 1e-12), f"decisive gap too small: {gap}"
            assert case["ref_left_rank"] <= 2 and case["ref_right_rank"] <= 2, (
                case["case_id"], case["ref_left_rank"], case["ref_right_rank"])

    cup = cases[0]
    assert cup["case_id"] == "CASE-CUP-000"
    assert abs(cup["gap_ref"] - CUP_GAP) < 1e-9, cup["gap_ref"]
    assert "瓷盏" in cup["left"]["name"] and "瓷盏" in cup["right"]["name"]
    assert cup["leader"] == "left"

    # ---- write artefacts ---------------------------------------------------
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    vf32 = array.array("f", V)  # float64 master -> engine float32 matrix
    with open(DATA_DIR / "vectors.f32", "wb") as f:
        vf32.tofile(f)
    with open(DATA_DIR / "acc_keys.i32", "wb") as f:
        acc_keys.tofile(f)
    with open(DATA_DIR / "catalog.json", "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, separators=(",", ":"))
    with open(DATA_DIR / "cases.json", "w", encoding="utf-8") as f:
        json.dump({"schema": "near-tie-retrieval-cases/v1", "seed": SEED,
                   "dims": D, "catalog_size": N, "cases": cases},
                  f, ensure_ascii=False, separators=(",", ":"))
    manifest = {
        "schema": "near-tie-retrieval-bench/v1",
        "seed": SEED,
        "catalog_size": N,
        "dims": D,
        "decisive_pairs": N_DECISIVE,
        "tie_pairs": N_TIE,
        "cup_case_id": "CASE-CUP-000",
        "cup_gap": CUP_GAP,
        "thresholds": {"min_qps_on_4_cores": 120, "max_peak_rss_mib": 420},
        "files": {
            "vectors_f32": "vectors.f32",
            "acc_keys_i32": "acc_keys.i32",
            "catalog": "catalog.json",
            "cases": "cases.json",
        },
        "elapsed_seconds": round(time.perf_counter() - t0, 2),
    }
    with open(DATA_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"dataset written to {DATA_DIR} in {manifest['elapsed_seconds']}s")
    print(f"  catalog={N} dim={D} cases={N_CASES} "
          f"(decisive={N_DECISIVE} incl. cup gap={cup['gap_ref']}, tie={N_TIE})")
    print(f"  cup ref scores: left={cup['ref_left_score']:.12f} "
          f"right={cup['ref_right_score']:.12f} gap={cup['gap_ref']}")
    tie0 = cases[N_DECISIVE]
    print(f"  tie T01 winner by accession: {tie0['tie_winner_side']} "
          f"({tie0[tie0['tie_winner_side']]['accession']})")


if __name__ == "__main__":
    try:
        build()
    except AssertionError as exc:
        print(f"DATA GENERATION ASSERTION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
