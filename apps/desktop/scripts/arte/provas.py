#!/usr/bin/env python3
"""Gera imagens de conferência visual para abelhas e estações."""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[4]
ARTE_DIR = ROOT / "apps" / "desktop" / "public" / "arte"
ABELHAS_DIR = ARTE_DIR / "abelhas"
ESTACOES_DIR = ARTE_DIR / "estacoes"
SCRIPTS_DIR = Path(__file__).resolve().parent

ROLES = [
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


def make_checker(w: int, h: int, sq: int = 12) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w]
    m = ((yy // sq) + (xx // sq)) % 2 == 0
    arr = np.where(m[:, :, None], (222, 228, 236), (244, 247, 250)).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def build_prova_abelhas(man_bees: dict) -> None:
    cell = 192
    names = list(man_bees.keys())
    chk = make_checker(cell, cell, 12)
    dark = Image.new("RGBA", (cell, cell), (11, 18, 32, 255))
    canvas = Image.new("RGB", (cell * 18, cell * len(names)), (11, 18, 32))

    for r, name in enumerate(names):
        info = man_bees[name]
        q = info["quadro"]
        atlas = Image.open(ABELHAS_DIR / info["arquivo"]).convert("RGBA")
        for f in range(9):
            frame = atlas.crop((f * q, 0, (f + 1) * q, q)).resize((cell, cell), Image.Resampling.LANCZOS)
            canvas.paste(Image.alpha_composite(chk, frame).convert("RGB"), (f * cell, r * cell))
            canvas.paste(Image.alpha_composite(dark, frame).convert("RGB"), ((9 + f) * cell, r * cell))

    canvas.save(SCRIPTS_DIR / "prova-abelhas.webp", format="WEBP", quality=92, method=4)


def build_prova_estacoes(man_bees: dict, man_est: dict) -> None:
    w, h = 640, 480
    cols, rows = 4, 3
    canvas = Image.new("RGB", (w * cols, h * rows), (11, 18, 32))
    draw = ImageDraw.Draw(canvas)

    # Approximate proportional bee scale on a 640x480 island (~170px tall character)
    bee_scale = 0.44

    for idx, (role, bee_name) in enumerate(ROLES):
        gx = (idx % cols) * w
        gy = (idx // cols) * h

        if role not in man_est:
            draw.rectangle((gx + 12, gy + 12, gx + w - 12, gy + h - 12), outline=(80, 95, 130), width=2)
            draw.text((gx + 32, gy + h // 2 - 12), f"{role} ({bee_name}) - PENDENTE (cota/servidor imagem)", fill=(255, 200, 90))
            continue

        st_info = man_est[role]
        island = Image.open(ESTACOES_DIR / st_info["arquivo"]).convert("RGBA")
        bg = Image.new("RGBA", (w, h), (11, 18, 32, 255))
        comp = Image.alpha_composite(bg, island)

        bee_info = man_bees[bee_name]
        q = bee_info["quadro"]
        atlas = Image.open(ABELHAS_DIR / bee_info["arquivo"]).convert("RGBA")
        frame0 = atlas.crop((0, 0, q, q))
        bw = int(round(q * bee_scale))
        bh = int(round(q * bee_scale))
        bee_sm = frame0.resize((bw, bh), Image.Resampling.LANCZOS)

        px = st_info["pes"]["x"] - int(round(bee_info["base"]["x"] * bee_scale))
        py = st_info["pes"]["y"] - int(round(bee_info["base"]["y"] * bee_scale))
        comp.paste(bee_sm, (px, py), bee_sm)

        canvas.paste(comp.convert("RGB"), (gx, gy))
        draw.text((gx + 16, gy + 14), f"{role} + {bee_name} (pes={st_info['pes']['x']},{st_info['pes']['y']})", fill=(255, 215, 110))

    canvas.save(SCRIPTS_DIR / "prova-estacoes.webp", format="WEBP", quality=92, method=4)


def main() -> None:
    man_bees = json.loads((ABELHAS_DIR / "manifesto.json").read_text(encoding="utf-8"))
    man_est = json.loads((ESTACOES_DIR / "manifesto.json").read_text(encoding="utf-8"))
    build_prova_abelhas(man_bees)
    build_prova_estacoes(man_bees, man_est)
    total = sum(p.stat().st_size for p in ARTE_DIR.rglob("*") if p.is_file())
    print(f"Total public/arte size: {total / (1024 * 1024):.2f} MB ({total} bytes)")


if __name__ == "__main__":
    main()
