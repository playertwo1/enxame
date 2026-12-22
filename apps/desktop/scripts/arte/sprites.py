#!/usr/bin/env python3
"""Extrai sprites transparentes, rostos e manifesto das 12 abelhas voxel."""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[4]
POSES_DIR = ROOT / "docs" / "arte" / "trajes" / "poses"
OUT_DIR = ROOT / "apps" / "desktop" / "public" / "arte" / "abelhas"
FACES_DIR = OUT_DIR / "rosto"

NAMES = [
    "Maestrina",
    "Dev",
    "Revisora",
    "Cientista",
    "Artista",
    "Engenheira",
    "Carteira",
    "Exploradora",
    "Arquivista",
    "Guarda",
    "Bombeira",
    "Astronauta",
]

FRAME_SIZE = 384
FACE_SIZE = 96
CELL_SIZE = 418
TARGET_BASE_X = 192
TARGET_BASE_Y = 358
SCALE = 0.90  # Uniform scale across all characters and frames

# Timings converted from docs/arte/trajes/animar.cjs (centiseconds -> ms)
WORK_ORDER = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1]
WORK_TIMES_MS = [240, 130, 130, 160, 130, 220, 130, 160, 130, 130]
REST_ORDER = [6, 7, 8, 7]
REST_TIMES_MS = [750, 380, 850, 380]


def estimate_background(arr: np.ndarray) -> np.ndarray:
    """Estimate smooth bilinear navy background across the 1254x1254 sheet."""
    h, w, _ = arr.shape
    pts_y = [2, CELL_SIZE, CELL_SIZE * 2, h - 3]
    pts_x = [2, CELL_SIZE, CELL_SIZE * 2, w - 3]
    grid = np.zeros((4, 4, 3), dtype=np.float32)
    for iy, y in enumerate(pts_y):
        for ix, x in enumerate(pts_x):
            patch = arr[max(0, y - 4) : min(h, y + 5), max(0, x - 4) : min(w, x + 5)]
            grid[iy, ix] = np.median(patch, axis=(0, 1))

    bg = np.zeros_like(arr, dtype=np.float32)
    for r in range(3):
        y0 = 0 if r == 0 else pts_y[r]
        y1 = h if r == 2 else pts_y[r + 1]
        ty = np.linspace(0.0, 1.0, y1 - y0, dtype=np.float32)[:, None, None]
        for c in range(3):
            x0 = 0 if c == 0 else pts_x[c]
            x1 = w if c == 2 else pts_x[c + 1]
            tx = np.linspace(0.0, 1.0, x1 - x0, dtype=np.float32)[None, :, None]
            top = (1.0 - tx) * grid[r, c] + tx * grid[r, c + 1]
            bot = (1.0 - tx) * grid[r + 1, c] + tx * grid[r + 1, c + 1]
            bg[y0:y1, x0:x1] = (1.0 - ty) * top + ty * bot
    return bg


def dilate_mask(mask: np.ndarray, iters: int = 1) -> np.ndarray:
    out = mask.copy()
    for _ in range(iters):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = (
            out
            | p[:-2, 1:-1]
            | p[2:, 1:-1]
            | p[1:-1, :-2]
            | p[1:-1, 2:]
            | p[:-2, :-2]
            | p[:-2, 2:]
            | p[2:, :-2]
            | p[2:, 2:]
        )
    return out


def propagate_fg_color(rgb: np.ndarray, solid_mask: np.ndarray, iters: int = 6) -> np.ndarray:
    """Propagate interior solid foreground colors outward to eliminate dark fringes."""
    col = rgb.copy()
    known = solid_mask.copy()
    h, w = known.shape
    for _ in range(iters):
        if known.all():
            break
        p_col = np.pad(col, ((1, 1), (1, 1), (0, 0)), mode="edge")
        p_kn = np.pad(known, ((1, 1), (1, 1)), mode="constant", constant_values=False)
        acc = np.zeros_like(col)
        cnt = np.zeros((h, w), dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                ys = slice(1 + dy, 1 + dy + h)
                xs = slice(1 + dx, 1 + dx + w)
                k = p_kn[ys, xs]
                acc += np.where(k[:, :, None], p_col[ys, xs], 0.0)
                cnt += k.astype(np.float32)
        upd = (~known) & (cnt > 0)
        col[upd] = acc[upd] / cnt[upd, None]
        known = known | upd
    return col


def build_sheet_rgba(arr: np.ndarray, bg: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Build foreground binary mask + decontaminated RGBA across full 1254x1254 sheet."""
    h, w, _ = arr.shape
    dist = np.linalg.norm(arr - bg, axis=2)
    max_rgb = arr.max(axis=2)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    pad = np.pad(arr, ((1, 1), (1, 1), (0, 0)), mode="edge")
    grad = np.maximum.reduce(
        [
            np.linalg.norm(arr - pad[:-2, 1:-1], axis=2),
            np.linalg.norm(arr - pad[2:, 1:-1], axis=2),
            np.linalg.norm(arr - pad[1:-1, :-2], axis=2),
            np.linalg.norm(arr - pad[1:-1, 2:], axis=2),
        ]
    )

    local_y = np.broadcast_to((np.arange(h) % CELL_SIZE)[:, None], (h, w))

    # Pure navy background
    pure_bg = dist <= 12.5
    # Floor shadow: purple-navy floor bounce or smooth dark floor umbra in lower zone
    purple_shadow = (
        (local_y >= 325)
        & (max_rgb <= 78)
        & (b >= r + 5)
        & (b >= g + 7)
        & (dist <= 55)
        & (grad <= 22)
    )
    dark_shadow = (local_y >= 335) & (max_rgb <= 22) & (grad <= 13) & (b >= r - 1)
    walkable = pure_bg | purple_shadow | dark_shadow

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if walkable[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if walkable[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(1, h - 1):
        if walkable[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if walkable[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    for div in (CELL_SIZE, CELL_SIZE * 2):
        for k in range(w):
            if pure_bg[div, k] and not visited[div, k]:
                visited[div, k] = True
                q.append((div, k))
            if pure_bg[k, div] and not visited[k, div]:
                visited[k, div] = True
                q.append((k, div))

    while q:
        cy, cx = q.popleft()
        if cy > 0 and not visited[cy - 1, cx] and walkable[cy - 1, cx]:
            visited[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and not visited[cy + 1, cx] and walkable[cy + 1, cx]:
            visited[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and not visited[cy, cx - 1] and walkable[cy, cx - 1]:
            visited[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and not visited[cy, cx + 1] and walkable[cy, cx + 1]:
            visited[cy, cx + 1] = True
            q.append((cy, cx + 1))

    fg = ~visited
    # Only punch enclosed pure flat navy background holes (never dark plume creases)
    fg = fg & (~(fg & (dist <= 6.5) & (b >= 24)))

    # Remove outer blue bloom halo (e.g. Guarda plume)
    near_bg_4 = dilate_mask(~fg, 4)
    blue_halo = (
        fg
        & near_bg_4
        & (max_rgb <= 70)
        & (dist <= 46)
        & (b >= r + 4)
        & (b >= g + 6)
    )
    fg_core = fg & (~blue_halo)

    ring1 = fg_core & dilate_mask(~fg_core, 1)
    ring2 = fg_core & (~ring1) & dilate_mask(~fg_core, 2)
    ring3 = fg_core & (~ring1) & (~ring2) & dilate_mask(~fg_core, 3)
    solid_inner = fg_core & (~ring1) & (~ring2)

    # Propagate bright interior colors outward to decontaminate border & glow rings
    prop_fg = propagate_fg_color(arr, solid_inner, iters=6)
    prop_bright = prop_fg.max(axis=2)

    alpha = np.where(fg_core, 1.0, 0.0).astype(np.float32)
    # Normal AA edge feather on ring1 & ring2
    alpha = np.where(ring1, np.clip((dist - 12.0) / 70.0, 0.22, 0.92), alpha)
    alpha = np.where(ring2, np.maximum(alpha, np.clip((dist - 10.0) / 45.0, 0.55, 1.0)), alpha)

    # Soft glow transition where dark bloom surrounds a bright glowing interior (sparks, book, wings)
    glow_edge = (ring1 | ring2 | ring3) & (max_rgb <= 85) & (dist <= 65.0) & (prop_bright >= 135.0)
    alpha = np.where(glow_edge, np.minimum(alpha, np.clip((dist - 12.0) / 135.0, 0.06, 0.68)), alpha)

    # Keep subtle wing/spark outer cyan glow without dark border
    near_core_2 = dilate_mask(fg_core, 2)
    halo_keep = blue_halo & near_core_2 & (dist > 24.0)
    alpha = np.where(halo_keep, np.clip((dist - 20.0) / 120.0, 0.0, 0.28), alpha)

    rgb = arr.copy()
    m = (alpha > 0.01) & (alpha < 0.97)
    a3 = alpha[m][:, None]
    unmixed = np.clip((rgb[m] - (1.0 - a3) * bg[m]) / np.maximum(a3, 0.20), 0.0, 255.0)
    w_prop = np.clip(1.0 - a3, 0.15, 0.88)
    rgb[m] = np.clip((1.0 - w_prop) * unmixed + w_prop * prop_fg[m], 0.0, 255.0)
    rgb[alpha <= 0.01] = 0.0

    rgba = np.dstack([rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    return rgba, (alpha > 0.05)


def connected_components(mask: np.ndarray):
    """Fast scanline run-length 8-connected components with union-find."""
    h, w = mask.shape
    parent = [0]
    runs_by_row = []
    next_id = 1

    for y in range(h):
        row = mask[y]
        if not row.any():
            runs_by_row.append([])
            continue
        padded = np.concatenate(([False], row, [False]))
        diffs = np.diff(padded.astype(np.int8))
        starts = np.where(diffs == 1)[0].tolist()
        ends = np.where(diffs == -1)[0].tolist()
        row_runs = []
        for s, e in zip(starts, ends):
            parent.append(next_id)
            row_runs.append((s, e, next_id))
            next_id += 1
        runs_by_row.append(row_runs)

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    for y in range(1, h):
        prev_runs = runs_by_row[y - 1]
        cur_runs = runs_by_row[y]
        if not prev_runs or not cur_runs:
            continue
        i = j = 0
        while i < len(prev_runs) and j < len(cur_runs):
            ps, pe, pid = prev_runs[i]
            cs, ce, cid = cur_runs[j]
            # 8-connected overlap: [ps - 1, pe] intersects [cs, ce - 1] -> ps <= ce and cs <= pe
            if ps <= ce and cs <= pe:
                union(pid, cid)
            if pe < ce:
                i += 1
            else:
                j += 1

    # Flatten labels and accumulate component stats
    root_map = {}
    labels = np.zeros((h, w), dtype=np.int32)
    stats = {}  # id -> [area, sum_y, sum_x, miny, minx, maxy, maxx]
    comp_id = 0
    for y, row_runs in enumerate(runs_by_row):
        for s, e, rid in row_runs:
            r = find(rid)
            if r not in root_map:
                comp_id += 1
                root_map[r] = comp_id
                stats[comp_id] = [0, 0, 0, y, s, y, e - 1]
            cid = root_map[r]
            labels[y, s:e] = cid
            length = e - s
            st = stats[cid]
            st[0] += length
            st[1] += y * length
            st[2] += ((s + e - 1) * length) // 2
            if y < st[3]: st[3] = y
            if s < st[4]: st[4] = s
            if y > st[5]: st[5] = y
            if e - 1 > st[6]: st[6] = e - 1

    comps = [
        {
            "id": cid,
            "area": st[0],
            "bbox": (st[3], st[4], st[5] + 1, st[6] + 1),
            "centroid": (st[1] / st[0], st[2] / st[0]),
        }
        for cid, st in stats.items()
    ]
    return labels, comps


def assign_components_to_cells(rgba: np.ndarray, labels: np.ndarray, comps: list[dict]):
    """Group connected components into the 9 pose cells (handles cell-boundary overflow)."""
    bodies = {}
    used_ids = set()
    for r in range(3):
        for c in range(3):
            idx = r * 3 + c
            cy_nom = r * CELL_SIZE + CELL_SIZE / 2.0
            cx_nom = c * CELL_SIZE + CELL_SIZE / 2.0
            best = None
            best_score = -1e18
            for comp in comps:
                if comp["id"] in used_ids or comp["area"] < 1500:
                    continue
                cy, cx = comp["centroid"]
                dist2 = (cy - cy_nom) ** 2 + (cx - cx_nom) ** 2
                score = comp["area"] - dist2 * 0.5
                if score > best_score:
                    best_score = score
                    best = comp
            if best is None:
                raise RuntimeError(f"Could not find body component for cell {idx}")
            bodies[idx] = best
            used_ids.add(best["id"])

    cell_comp_ids = {i: [bodies[i]["id"]] for i in range(9)}
    for comp in comps:
        cid = comp["id"]
        if cid in used_ids or comp["area"] < 4:
            continue
        y0, x0, y1, x1 = comp["bbox"]
        sub_rgba = rgba[y0:y1, x0:x1]
        sub_lbl = labels[y0:y1, x0:x1] == cid
        max_bright = int(sub_rgba[:, :, :3][sub_lbl].max())
        cy, cx = comp["centroid"]
        local_y = cy % CELL_SIZE
        # Discard detached floor-shadow remnants at bottom of cell
        if comp["area"] <= 380 and max_bright <= 80 and local_y >= 325:
            continue

        best_idx = 0
        best_d = 1e18
        for idx, bcomp in bodies.items():
            by0, bx0, by1, bx1 = bcomp["bbox"]
            dy = max(by0 - y1, y0 - by1, 0)
            dx = max(bx0 - x1, x0 - bx1, 0)
            bcy, bcx = bcomp["centroid"]
            d = dy * dy + dx * dx + 0.001 * ((cy - bcy) ** 2 + (cx - bcx) ** 2)
            if d < best_d:
                best_d = d
                best_idx = idx
        cell_comp_ids[best_idx].append(cid)

    return bodies, cell_comp_ids


def process_character(name: str) -> dict:
    src_path = POSES_DIR / f"{name}.png"
    arr = np.array(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg = estimate_background(arr)
    rgba_sheet, mask_sheet = build_sheet_rgba(arr, bg)
    labels, comps = connected_components(mask_sheet)
    bodies, cell_comp_ids = assign_components_to_cells(rgba_sheet, labels, comps)

    extracted = []
    for idx in range(9):
        ids = cell_comp_ids[idx]
        sel = np.isin(labels, ids)
        ys, xs = np.where(sel)
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        crop = rgba_sheet[y0:y1, x0:x1].copy()
        crop_sel = sel[y0:y1, x0:x1]
        crop[~crop_sel] = 0

        body_id = bodies[idx]["id"]
        body_sel = (labels[y0:y1, x0:x1] == body_id) & (crop[:, :, 3] >= 120)
        bys, bxs = np.where(body_sel)
        body_bot = int(bys.max())
        lower_cut = int(bys.min() + 0.55 * (bys.max() - bys.min()))
        lower_xs = bxs[bys >= lower_cut]
        body_cx = (
            0.5 * (float(lower_xs.min()) + float(lower_xs.max()))
            if len(lower_xs)
            else 0.5 * (float(bxs.min()) + float(bxs.max()))
        )

        extracted.append(
            {
                "rgba": crop,
                "cell_y0": y0 % CELL_SIZE,
                "body_bot": body_bot,
                "body_bot_cell": (y0 % CELL_SIZE) + body_bot,
                "body_cx": body_cx,
            }
        )

    work_bots = [e["body_bot_cell"] for e in extracted[:6]]
    work_floor = float(np.percentile(work_bots, 75))

    scale = SCALE
    for idx, e in enumerate(extracted):
        h, w = e["rgba"].shape[:2]
        is_work = idx < 6
        if is_work and (work_floor - e["body_bot_cell"] > 10.0):
            bot_ref = work_floor - e["cell_y0"]
        else:
            bot_ref = float(e["body_bot"])
        if w * scale > FRAME_SIZE - 4:
            scale = min(scale, (FRAME_SIZE - 4) / w)
        if bot_ref * scale > TARGET_BASE_Y - 4:
            scale = min(scale, (TARGET_BASE_Y - 4) / bot_ref)
        if (h - bot_ref) * scale > (FRAME_SIZE - TARGET_BASE_Y - 4):
            scale = min(scale, (FRAME_SIZE - TARGET_BASE_Y - 4) / max(1.0, h - bot_ref))

    atlas = Image.new("RGBA", (FRAME_SIZE * 9, FRAME_SIZE), (0, 0, 0, 0))
    frame0_img = None

    for idx, e in enumerate(extracted):
        h, w = e["rgba"].shape[:2]
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        pil_crop = Image.fromarray(e["rgba"], "RGBA").resize((nw, nh), Image.Resampling.LANCZOS)

        is_work = idx < 6
        if is_work and (work_floor - e["body_bot_cell"] > 10.0):
            bot_in_crop = (work_floor - e["cell_y0"]) * scale
        else:
            bot_in_crop = e["body_bot"] * scale

        cx_in_crop = e["body_cx"] * scale
        dx = int(round(TARGET_BASE_X - cx_in_crop))
        dy = int(round(TARGET_BASE_Y - bot_in_crop))

        dx = max(0, min(FRAME_SIZE - nw, dx))
        dy = max(0, min(FRAME_SIZE - nh, dy))

        frame_canvas = Image.new("RGBA", (FRAME_SIZE, FRAME_SIZE), (0, 0, 0, 0))
        frame_canvas.paste(pil_crop, (dx, dy))
        atlas.paste(frame_canvas, (idx * FRAME_SIZE, 0))
        if idx == 0:
            frame0_img = frame_canvas

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    FACES_DIR.mkdir(parents=True, exist_ok=True)

    atlas.save(
        OUT_DIR / f"{name}.webp",
        format="WEBP",
        lossless=False,
        quality=94,
        alpha_quality=100,
        exact=True,
        method=6,
    )

    # Extract 96x96 cropped face from Frame 0 (roomy enough for hats, crowns, plumes, antennae)
    f0 = np.array(frame0_img)
    alpha0 = f0[:, :, 3] > 60
    ys0, xs0 = np.where(alpha0)
    top_y, bot_y = int(ys0.min()), int(ys0.max())
    r0, g0, b0 = f0[:, :, 0], f0[:, :, 1], f0[:, :, 2]
    yellow_face = alpha0 & (r0 > 180) & (g0 > 120) & (b0 < 100)
    yy_grid = np.broadcast_to(np.arange(FRAME_SIZE)[:, None], (FRAME_SIZE, FRAME_SIZE))
    yellow_upper = yellow_face & (yy_grid <= top_y + 0.52 * (bot_y - top_y))
    if yellow_upper.any():
        fy, fx = np.where(yellow_upper)
        cx_face = 0.5 * (float(fx.min()) + float(fx.max()))
        cy_face = 0.5 * (float(fy.min()) + float(fy.max()))
        face_w = float(fx.max() - fx.min() + 1)
        side = max(165, min(245, int(round(face_w * 2.35))))
        cy_crop = cy_face - side * 0.14
    else:
        cx_face = 0.5 * (float(xs0.min()) + float(xs0.max()))
        side = 190
        cy_crop = top_y + side * 0.52

    x0_f = max(0, min(FRAME_SIZE - side, int(round(cx_face - side / 2))))
    y0_f = max(0, min(FRAME_SIZE - side, int(round(cy_crop - side / 2))))
    face_crop = frame0_img.crop((x0_f, y0_f, x0_f + side, y0_f + side)).resize(
        (FACE_SIZE, FACE_SIZE), Image.Resampling.LANCZOS
    )
    face_crop.save(
        FACES_DIR / f"{name}.webp",
        format="WEBP",
        lossless=False,
        quality=94,
        alpha_quality=100,
        exact=True,
        method=6,
    )

    return {
        "arquivo": f"{name}.webp",
        "quadro": FRAME_SIZE,
        "trabalho": WORK_ORDER,
        "tempos": WORK_TIMES_MS,
        "repouso": REST_ORDER,
        "temposRepouso": REST_TIMES_MS,
        "base": {"x": TARGET_BASE_X, "y": TARGET_BASE_Y},
    }


def main() -> None:
    manifesto = {}
    for name in NAMES:
        print(f"Processing {name}...", flush=True)
        manifesto[name] = process_character(name)
    manifesto_path = OUT_DIR / "manifesto.json"
    manifesto_path.write_text(json.dumps(manifesto, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Done. Wrote {len(manifesto)} characters to {OUT_DIR}")


if __name__ == "__main__":
    main()
