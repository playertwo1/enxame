#!/usr/bin/env python3
"""Processa estações isométricas, colmeia e ícone do Enxame Desktop."""

from __future__ import annotations

import argparse
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[4]
OUT_ARTE = ROOT / "apps" / "desktop" / "public" / "arte"
OUT_ESTACOES = OUT_ARTE / "estacoes"

STATIONS = [
    ("coordination", "Maestrina"),
    ("code", "Dev"),
    ("review", "Revisora"),
    ("test", "Cientista"),
    ("design", "Artista"),
    ("build", "Engenheira"),
    ("handoff", "Carteira"),
    ("research", "Exploradora"),
    ("docs", "Arquivista"),
    ("security", "Guarda"),
    ("bugfix", "Bombeira"),
    ("release", "Astronauta"),
]

TARGET_W = 640
TARGET_H = 480
TARGET_SLAB_W = 472.0
TARGET_BASE_X = 320.0
TARGET_BASE_Y = 458.0
DEFAULT_PES_X = 320
DEFAULT_PES_Y = 374
COLMEIA_W = 420
ICON_SIZE = 1024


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


def estimate_corner_bg(arr: np.ndarray) -> np.ndarray:
    """Bilinear background estimate from the 4 corners."""
    h, w, _ = arr.shape
    c00 = np.median(arr[:24, :24], axis=(0, 1))
    c01 = np.median(arr[:24, -24:], axis=(0, 1))
    c10 = np.median(arr[-24:, :24], axis=(0, 1))
    c11 = np.median(arr[-24:, -24:], axis=(0, 1))
    ty = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    tx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :, None]
    top = (1.0 - tx) * c00 + tx * c01
    bot = (1.0 - tx) * c10 + tx * c11
    return (1.0 - ty) * top + ty * bot


def propagate_fg_color(rgb: np.ndarray, solid_mask: np.ndarray, iters: int = 6) -> np.ndarray:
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


def cutout_dark_navy(arr: np.ndarray, allow_upper_holes: bool = True) -> np.ndarray:
    """Remove flat dark-navy background via border flood-fill with glow-safe soft alpha."""
    h, w, _ = arr.shape
    bg = estimate_corner_bg(arr)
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

    # Walkable outer background: strict threshold (dist <= 7.5) so shadowed dark stone
    # blocks at the bottom of islands/colmeia (dist ~ 9-16) are never eaten.
    walkable = (dist <= 7.5) | ((dist <= 11.0) & (b >= r + 12.0) & (max_rgb <= 42.0) & (grad <= 6.0))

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

    yy = np.broadcast_to(np.arange(h)[:, None], (h, w))
    # Punch enclosed pure navy openings ONLY in upper trellis/props zone (never under benches/stone)
    if allow_upper_holes:
        upper_hole = fg & (yy < int(h * 0.46)) & (dist <= 3.8) & (b >= r + 12.0) & (max_rgb <= 34.0)
        fg = fg & (~upper_hole)

    # Identify soft outer glow/bloom halos:
    # - Warm bottom rim glow (r >= b + 4, low grad)
    # - Upper-half lamp/lantern/steam/monitor dark glow (yy < 0.55*h, low grad, max_rgb <= 75)
    # Never touch neutral/cool dark slate stone blocks in the lower slab!
    near_bg_14 = dilate_mask(~fg, 14)
    warm_halo = (r >= b + 4.0) & (max_rgb <= 85.0) & (grad <= 14.0)
    upper_prop_glow = (yy < int(h * 0.55)) & (dist <= 52.0) & (max_rgb <= 75.0) & (grad <= 12.0)
    outer_glow = fg & near_bg_14 & (warm_halo | upper_prop_glow)

    glow_mask = np.zeros((h, w), dtype=bool)
    seed_ys, seed_xs = np.where(outer_glow & dilate_mask(~fg, 1))
    gq = deque(zip(seed_ys.tolist(), seed_xs.tolist()))
    for sy, sx in gq:
        glow_mask[sy, sx] = True
    while gq:
        cy, cx = gq.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not glow_mask[ny, nx] and outer_glow[ny, nx]:
                glow_mask[ny, nx] = True
                gq.append((ny, nx))

    fg_solid_core = fg & (~glow_mask)
    ring1 = fg_solid_core & dilate_mask(~fg_solid_core, 1)
    ring2 = fg_solid_core & (~ring1) & dilate_mask(~fg_solid_core, 2)
    solid = fg_solid_core & (~ring1) & (~ring2)

    alpha = np.where(fg_solid_core, 1.0, 0.0).astype(np.float32)
    alpha = np.where(ring1, np.clip((dist - 10.0) / 55.0, 0.30, 0.94), alpha)
    alpha = np.where(ring2, np.maximum(alpha, np.clip((dist - 8.0) / 35.0, 0.65, 1.0)), alpha)

    glow_alpha = np.clip((dist - 14.0) / 130.0, 0.0, 0.42)
    chroma = max_rgb - np.minimum(np.minimum(r, g), b)
    glow_alpha = np.where(chroma >= 12.0, glow_alpha, glow_alpha * 0.20)
    alpha = np.where(glow_mask, glow_alpha, alpha)

    prop_fg = propagate_fg_color(arr, solid, iters=6)
    rgb = arr.copy()
    m = (alpha > 0.01) & (alpha < 0.97)
    a3 = alpha[m][:, None]
    unmixed = np.clip((rgb[m] - (1.0 - a3) * bg[m]) / np.maximum(a3, 0.16), 0.0, 255.0)
    w_prop = np.where(glow_mask[m][:, None], 0.25, np.clip(1.0 - a3, 0.15, 0.78))
    rgb[m] = np.clip((1.0 - w_prop) * unmixed + w_prop * prop_fg[m], 0.0, 255.0)
    rgb[alpha <= 0.01] = 0.0

    return np.dstack([rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])


def find_raw_file(src_dir: Path, prefix: str) -> Path | None:
    matches = sorted(src_dir.glob(f"{prefix}_raw*.jpg")) + sorted(src_dir.glob(f"{prefix}_raw*.png"))
    if not matches:
        return None
    return matches[-1]


def process_station(role: str, raw_path: Path) -> dict:
    arr = np.array(Image.open(raw_path).convert("RGB"), dtype=np.float32)
    rgba = cutout_dark_navy(arr, allow_upper_holes=True)
    opaque = rgba[:, :, 3] >= 120
    ys, xs = np.where(opaque)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1

    slab_top = y0 + int(0.58 * (y1 - y0))
    slab_ys, slab_xs = np.where(opaque[slab_top:y1, :])
    slab_w = float(slab_xs.max() - slab_xs.min() + 1)

    tip_y = int(ys.max())
    tip_xs = xs[ys >= tip_y - 4]
    tip_cx = float(np.mean(tip_xs))

    # Include subtle bottom glow margin in crop bounds
    gy, gx = np.where(rgba[:, :, 3] >= 10)
    cy0, cy1 = min(y0, int(gy.min())), max(y1, int(gy.max()) + 1)
    cx0, cx1 = min(x0, int(gx.min())), max(x1, int(gx.max()) + 1)

    scale = TARGET_SLAB_W / slab_w
    if (tip_y - cy0) * scale > TARGET_BASE_Y - 6:
        scale = min(scale, (TARGET_BASE_Y - 6) / max(1.0, tip_y - cy0))
    if (cx1 - cx0) * scale > TARGET_W - 12:
        scale = min(scale, (TARGET_W - 12) / (cx1 - cx0))

    crop = Image.fromarray(rgba[cy0:cy1, cx0:cx1], "RGBA")
    nw = max(1, int(round(crop.width * scale)))
    nh = max(1, int(round(crop.height * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    dx = int(round(TARGET_BASE_X - (tip_cx - cx0) * scale))
    dy = int(round(TARGET_BASE_Y - (tip_y - cy0) * scale))
    dx = max(0, min(TARGET_W - nw, dx))
    dy = max(0, min(TARGET_H - nh, dy))

    canvas = Image.new("RGBA", (TARGET_W, TARGET_H), (0, 0, 0, 0))
    canvas.paste(resized, (dx, dy))

    OUT_ESTACOES.mkdir(parents=True, exist_ok=True)
    out_file = f"{role}.webp"
    canvas.save(
        OUT_ESTACOES / out_file,
        format="WEBP",
        lossless=False,
        quality=94,
        alpha_quality=100,
        exact=True,
        method=6,
    )

    return {
        "arquivo": out_file,
        "pes": {"x": DEFAULT_PES_X, "y": DEFAULT_PES_Y},
    }


def process_colmeia(raw_path: Path) -> None:
    arr = np.array(Image.open(raw_path).convert("RGB"), dtype=np.float32)
    rgba = cutout_dark_navy(arr, allow_upper_holes=False)
    ys, xs = np.where(rgba[:, :, 3] >= 25)
    pad = 8
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(arr.shape[0], int(ys.max()) + 1 + pad)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(arr.shape[1], int(xs.max()) + 1 + pad)
    crop = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
    nh = max(1, int(round(crop.height * (COLMEIA_W / crop.width))))
    out = crop.resize((COLMEIA_W, nh), Image.Resampling.LANCZOS)
    OUT_ARTE.mkdir(parents=True, exist_ok=True)
    out.save(
        OUT_ARTE / "colmeia.webp",
        format="WEBP",
        lossless=False,
        quality=94,
        alpha_quality=100,
        exact=True,
        method=6,
    )


def process_icone(raw_path: Path) -> None:
    # Crop slightly inset inside the outer rounded-square bevel to avoid white corner artifacts,
    # then apply a crisp 4x-supersampled geometric rounded-square alpha mask at 1024x1024.
    raw = Image.open(raw_path).convert("RGB")
    arr = np.array(raw, dtype=np.float32)
    lum = arr.mean(axis=2)
    # Find bounding box of the dark navy square interior along center rows/cols
    h, w = lum.shape
    mid_y, mid_x = h // 2, w // 2
    xs_dark = np.where(lum[mid_y, :] < 95)[0]
    ys_dark = np.where(lum[:, mid_x] < 95)[0]
    inset = 10
    x0 = int(xs_dark.min()) + inset
    x1 = int(xs_dark.max()) + 1 - inset
    y0 = int(ys_dark.min()) + inset
    y1 = int(ys_dark.max()) + 1 - inset
    sq = raw.crop((x0, y0, x1, y1)).resize((ICON_SIZE, ICON_SIZE), Image.Resampling.LANCZOS)

    ss = 4
    mask_hi = Image.new("L", (ICON_SIZE * ss, ICON_SIZE * ss), 0)
    draw = ImageDraw.Draw(mask_hi)
    draw.rounded_rectangle(
        (0, 0, ICON_SIZE * ss - 1, ICON_SIZE * ss - 1),
        radius=220 * ss,
        fill=255,
    )
    mask = mask_hi.resize((ICON_SIZE, ICON_SIZE), Image.Resampling.LANCZOS)
    sq_rgba = sq.convert("RGBA")
    sq_rgba.putalpha(mask)

    OUT_ARTE.mkdir(parents=True, exist_ok=True)
    sq_rgba.save(OUT_ARTE / "icone.png", format="PNG", optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src-dir", type=Path, required=True)
    args = parser.parse_args()

    manifesto = {}
    for role, _bee in STATIONS:
        raw = find_raw_file(args.src_dir, role)
        if raw is None:
            print(f"SKIP {role}: raw image not found")
            continue
        print(f"Processing station {role} from {raw.name}...", flush=True)
        manifesto[role] = process_station(role, raw)

    OUT_ESTACOES.mkdir(parents=True, exist_ok=True)
    (OUT_ESTACOES / "manifesto.json").write_text(
        json.dumps(manifesto, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    colmeia_raw = find_raw_file(args.src_dir, "colmeia")
    if colmeia_raw:
        print(f"Processing colmeia from {colmeia_raw.name}...", flush=True)
        process_colmeia(colmeia_raw)

    icone_raw = find_raw_file(args.src_dir, "icone")
    if icone_raw:
        print(f"Processing icone from {icone_raw.name}...", flush=True)
        process_icone(icone_raw)

    print(f"Done. Processed {len(manifesto)} stations.")


if __name__ == "__main__":
    main()
