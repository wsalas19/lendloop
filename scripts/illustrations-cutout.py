#!/usr/bin/env python3
"""Cut the paper background out of illustration scans -> transparent PNGs.

Usage:
    python scripts/illustrations-cutout.py [folder]     # default: public/illustrations

For every *.jpeg / *.jpg in the folder it flood-fills background-like pixels from the
image border (so interior whites such as shirts or paper notes stay opaque), gives the
anti-aliased ink rim a soft alpha, and writes <name>.png next to the source. Existing
transparent PNGs are never touched. Requires: pillow, numpy, scipy.
"""
import glob
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


def cutout(src_path: str) -> dict:
    dst_path = os.path.splitext(src_path)[0] + ".png"
    arr = np.asarray(Image.open(src_path).convert("RGB")).astype(np.float32)

    strip = 10
    border = np.concatenate(
        [
            arr[:strip].reshape(-1, 3),
            arr[-strip:].reshape(-1, 3),
            arr[:, :strip].reshape(-1, 3),
            arr[:, -strip:].reshape(-1, 3),
        ]
    )
    bg = np.median(border, axis=0)
    dist = np.abs(arr - bg).max(axis=2)
    bdist = np.abs(border - bg).max(axis=1)

    # Passable = paper-like: close to the estimated background, bright and unsaturated.
    thr = float(np.clip(np.percentile(bdist, 99.5) + 6.0, 14.0, 24.0))
    lum = arr.mean(axis=2)
    sat = arr.max(axis=2) - arr.min(axis=2)
    passable = (dist <= thr) & (lum > 196) & (sat < 30)

    # Keep only background-like regions connected to the image border.
    labels, _ = ndimage.label(passable, structure=np.ones((3, 3), dtype=int))
    border_labels = np.unique(
        np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])
    )
    border_labels = border_labels[border_labels != 0]
    outside = np.isin(labels, border_labels) & passable

    # Soft anti-aliased rim within 2.6 px of the exterior for light, low-saturation pixels.
    dist_out = ndimage.distance_transform_edt(~outside)
    alpha = np.where(outside, 0.0, 1.0).astype(np.float32)
    t_lo, t_hi = thr * 0.8, 60.0
    rim = (~outside) & (dist_out <= 2.6) & (lum > 150) & (sat < 50)
    soft = np.clip((dist - t_lo) / (t_hi - t_lo), 0.0, 1.0)
    alpha = np.where(rim, np.minimum(alpha, soft), alpha)

    # Bleed the paper colour into fully transparent pixels so resampling never halos black.
    rgb = arr.copy()
    rgb[alpha <= 0.01] = bg
    rgba = np.dstack([rgb, alpha * 255.0]).clip(0, 255).astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(dst_path, "PNG", optimize=True)
    return {
        "name": os.path.basename(dst_path),
        "transparent_pct": round(float((alpha < 0.01).mean()) * 100, 1),
        "kb": round(os.path.getsize(dst_path) / 1024),
    }


def main() -> None:
    folder = sys.argv[1] if len(sys.argv) > 1 else "public/illustrations"
    sources = sorted(glob.glob(os.path.join(folder, "*.jpeg")) + glob.glob(os.path.join(folder, "*.jpg")))
    if not sources:
        print(f"No .jpeg/.jpg files found in {folder}")
        return
    for src in sources:
        print(cutout(src))
    print("Now run: npm run illustrations:sync")


if __name__ == "__main__":
    main()
