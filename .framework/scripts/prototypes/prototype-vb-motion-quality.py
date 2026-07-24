#!/usr/bin/env python3
"""
prototype-vb-motion-quality.py — throwaway prototype for the /vb-motion-quality skill.

Emits a single PNG with three diagnostic panels for a video:
  1. SSIM(frame, neighbor) line graph  — frame doubles / drops / scene cuts
  2. Per-frame mean optical-flow-style luma delta line graph — motion timeline
  3. Frame-interval histogram — CFR vs VFR / drops

ffmpeg does the signal extraction (ssim filter, frame stats), PIL renders the panels.

Usage:
  python3 prototype-vb-motion-quality.py <video.mp4> [out.png]
"""
import csv
import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)


def probe(video):
    out = run([
        "ffprobe", "-v", "error",
        "-show_entries", "stream=codec_type,r_frame_rate,nb_frames,duration,width,height",
        "-of", "default=noprint_wrappers=1", video,
    ]).stdout
    info = {}
    cur = None
    for line in out.splitlines():
        if "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k == "codec_type":
            cur = v
            info.setdefault(cur, {})
        elif cur:
            info[cur][k] = v
    return info


def ssim_per_frame(video, tmp):
    """Run ffmpeg ssim filter against the video itself shifted by one frame."""
    log = tmp / "ssim.log"
    # Compare frame N to frame N-1: split, trim ref, ssim them.
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", video,
        "-filter_complex",
        f"[0:v]split=2[a][b];[b]trim=start_frame=1,setpts=PTS-STARTPTS[bshift];"
        f"[a][bshift]ssim=stats_file={log}",
        "-f", "null", "-",
    ]
    run(cmd)
    vals = []
    with log.open() as f:
        for line in f:
            m = re.search(r"All:([\d.]+)", line)
            if m:
                vals.append(float(m.group(1)))
    return vals


def luma_delta_per_frame(video, tmp):
    """Mean absolute luma delta between consecutive frames — cheap motion proxy."""
    log = tmp / "tblend.log"
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", video,
        "-vf", f"tblend=all_mode=difference,signalstats,metadata=mode=print:file={log}",
        "-an", "-f", "null", "-",
    ]
    run(cmd)
    vals = []
    with log.open() as f:
        for line in f:
            m = re.search(r"YAVG=([\d.]+)", line)
            if m:
                vals.append(float(m.group(1)))
    return vals


def frame_pts_intervals(video):
    """Use ffprobe to read per-frame pts_time, compute intervals."""
    out = run([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "frame=pts_time", "-of", "csv=p=0", video,
    ]).stdout
    tokens = re.split(r"[\s,]+", out)
    times = []
    for x in tokens:
        if not x or x == "N/A":
            continue
        try:
            times.append(float(x))
        except ValueError:
            continue
    if len(times) < 2:
        return []
    return [(times[i] - times[i - 1]) * 1000.0 for i in range(1, len(times))]


# --- rendering --------------------------------------------------------------

def load_font(size=14):
    candidates = [
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/SFNS.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except OSError:
                continue
    return ImageFont.load_default()


PANEL_W = 1400
PANEL_H = 260
PAD_L = 80
PAD_R = 30
PAD_T = 40
PAD_B = 40
HEADER_H = 60


def draw_line_panel(canvas, y0, title, values, ylabel, yrange=None, ymarkers=None, color=(40, 110, 200)):
    draw = ImageDraw.Draw(canvas)
    font_title = load_font(18)
    font_axis = load_font(12)
    font_label = load_font(13)

    x0 = PAD_L
    x1 = PANEL_W - PAD_R
    y_top = y0 + PAD_T
    y_bot = y0 + PANEL_H - PAD_B
    w = x1 - x0
    h = y_bot - y_top

    draw.text((PAD_L, y0 + 8), title, fill=(20, 20, 20), font=font_title)
    draw.text((PAD_L, y0 + 30), ylabel, fill=(90, 90, 90), font=font_label)

    if not values:
        draw.text((x0 + w // 2 - 40, y_top + h // 2), "no data", fill=(180, 60, 60), font=font_label)
        return

    if yrange is None:
        vmin = min(values)
        vmax = max(values)
        if vmax - vmin < 1e-9:
            vmax = vmin + 1.0
    else:
        vmin, vmax = yrange

    # axes
    draw.line([(x0, y_top), (x0, y_bot)], fill=(120, 120, 120), width=1)
    draw.line([(x0, y_bot), (x1, y_bot)], fill=(120, 120, 120), width=1)

    # y ticks
    ticks = ymarkers if ymarkers else [vmin, (vmin + vmax) / 2, vmax]
    for t in ticks:
        if vmax == vmin:
            continue
        ty = y_bot - (t - vmin) / (vmax - vmin) * h
        draw.line([(x0 - 4, ty), (x0, ty)], fill=(120, 120, 120), width=1)
        draw.text((x0 - 70, ty - 7), f"{t:.3f}" if abs(t) < 10 else f"{t:.1f}", fill=(80, 80, 80), font=font_axis)
        draw.line([(x0, ty), (x1, ty)], fill=(230, 230, 230), width=1)

    # x ticks: 0%, 25%, 50%, 75%, 100%
    for frac in [0.0, 0.25, 0.5, 0.75, 1.0]:
        tx = x0 + frac * w
        draw.line([(tx, y_bot), (tx, y_bot + 4)], fill=(120, 120, 120), width=1)
        draw.text((tx - 10, y_bot + 6), f"{int(frac*100)}%", fill=(80, 80, 80), font=font_axis)

    # data line
    n = len(values)
    pts = []
    for i, v in enumerate(values):
        px = x0 + (i / max(1, n - 1)) * w
        py = y_bot - (v - vmin) / (vmax - vmin) * h if vmax != vmin else y_bot
        py = max(y_top, min(y_bot, py))
        pts.append((px, py))
    if len(pts) >= 2:
        draw.line(pts, fill=color, width=2)

    # summary stats
    mean = sum(values) / len(values)
    vmin_v = min(values)
    vmax_v = max(values)
    draw.text(
        (x1 - 280, y0 + 8),
        f"n={n}  min={vmin_v:.3f}  mean={mean:.3f}  max={vmax_v:.3f}",
        fill=(60, 60, 60), font=font_label,
    )


def draw_histogram_panel(canvas, y0, title, values, xlabel, color=(180, 80, 40)):
    draw = ImageDraw.Draw(canvas)
    font_title = load_font(18)
    font_axis = load_font(12)
    font_label = load_font(13)

    x0 = PAD_L
    x1 = PANEL_W - PAD_R
    y_top = y0 + PAD_T
    y_bot = y0 + PANEL_H - PAD_B
    w = x1 - x0
    h = y_bot - y_top

    draw.text((PAD_L, y0 + 8), title, fill=(20, 20, 20), font=font_title)
    draw.text((PAD_L, y0 + 30), xlabel, fill=(90, 90, 90), font=font_label)

    if not values:
        draw.text((x0 + w // 2 - 40, y_top + h // 2), "no data", fill=(180, 60, 60), font=font_label)
        return

    vmin = min(values)
    vmax = max(values)
    if vmax - vmin < 1e-6:
        # pure CFR — one bin
        vmin = vmin - 1
        vmax = vmax + 1
    nbins = 40
    bins = [0] * nbins
    for v in values:
        idx = int((v - vmin) / (vmax - vmin) * nbins)
        idx = max(0, min(nbins - 1, idx))
        bins[idx] += 1
    bmax = max(bins) or 1

    # axes
    draw.line([(x0, y_top), (x0, y_bot)], fill=(120, 120, 120), width=1)
    draw.line([(x0, y_bot), (x1, y_bot)], fill=(120, 120, 120), width=1)

    # bars
    bw = w / nbins
    for i, c in enumerate(bins):
        if c == 0:
            continue
        bh = (c / bmax) * h
        bx0 = x0 + i * bw
        bx1 = bx0 + bw - 1
        by0 = y_bot - bh
        draw.rectangle([(bx0, by0), (bx1, y_bot)], fill=color, outline=(60, 30, 10))

    # x ticks at min / mid / max
    for frac, label_v in [(0.0, vmin), (0.5, (vmin + vmax) / 2), (1.0, vmax)]:
        tx = x0 + frac * w
        draw.line([(tx, y_bot), (tx, y_bot + 4)], fill=(120, 120, 120), width=1)
        draw.text((tx - 18, y_bot + 6), f"{label_v:.2f}", fill=(80, 80, 80), font=font_axis)

    mean = sum(values) / len(values)
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))
    draw.text(
        (x1 - 280, y0 + 8),
        f"n={len(values)}  mean={mean:.2f}ms  sd={sd:.2f}ms",
        fill=(60, 60, 60), font=font_label,
    )


def render(video, out_png, ssim_vals, luma_vals, intervals, info):
    n_panels = 3
    total_h = HEADER_H + n_panels * PANEL_H
    img = Image.new("RGB", (PANEL_W, total_h), (250, 250, 250))
    draw = ImageDraw.Draw(img)

    font_h = load_font(20)
    font_sub = load_font(13)
    name = Path(video).name
    v = info.get("video", {})
    dur = float(v.get("duration", 0))
    fps_str = v.get("r_frame_rate", "?")
    res = f"{v.get('width','?')}x{v.get('height','?')}"
    has_audio = "audio" in info
    header = f"vb-motion-quality (prototype):  {name}"
    sub = f"{res}  {fps_str} fps  {dur:.2f}s  {v.get('nb_frames','?')} frames  audio:{'yes' if has_audio else 'no'}"
    draw.text((PAD_L, 10), header, fill=(20, 20, 20), font=font_h)
    draw.text((PAD_L, 36), sub, fill=(90, 90, 90), font=font_sub)

    draw_line_panel(
        img, HEADER_H,
        "1. SSIM (frame vs previous)  —  drops to <0.95 = scene cuts or stutter candidates",
        ssim_vals, "SSIM (1.0 = identical, lower = more change)",
        yrange=(min(0.7, min(ssim_vals) - 0.05) if ssim_vals else 0.7, 1.005),
        ymarkers=[0.7, 0.85, 0.95, 1.0],
        color=(40, 110, 200),
    )
    draw_line_panel(
        img, HEADER_H + PANEL_H,
        "2. Mean luma delta per frame  —  motion intensity timeline (spikes = cuts or large moves)",
        luma_vals, "mean |Y(t) - Y(t-1)| (0-255)",
        color=(60, 140, 80),
    )
    draw_histogram_panel(
        img, HEADER_H + 2 * PANEL_H,
        "3. Inter-frame interval histogram  —  spike at one bin = CFR clean; spread = VFR / drops",
        intervals, "frame interval (ms) — 24fps target = 41.67ms",
        color=(200, 100, 60),
    )

    img.save(out_png)


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    video = argv[1]
    out_png = argv[2] if len(argv) > 2 else str(Path(video).with_suffix(".motion-quality.png"))

    print(f"[probe] {video}")
    info = probe(video)
    print(f"[probe] {info}")

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        print("[ssim] computing per-frame SSIM (frame N vs N-1)...")
        ssim_vals = ssim_per_frame(video, tmp)
        print(f"[ssim] got {len(ssim_vals)} values, mean={sum(ssim_vals)/max(1,len(ssim_vals)):.4f}")

        print("[luma] computing per-frame luma delta...")
        luma_vals = luma_delta_per_frame(video, tmp)
        print(f"[luma] got {len(luma_vals)} values")

        print("[pts] reading frame timestamps...")
        intervals = frame_pts_intervals(video)
        print(f"[pts] got {len(intervals)} intervals")

        print(f"[render] -> {out_png}")
        render(video, out_png, ssim_vals, luma_vals, intervals, info)

    print(f"[done] {out_png}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
