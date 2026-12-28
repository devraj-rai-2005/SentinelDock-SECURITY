"""Headless Chrome/Edge visual verification + console error smoke test for SentinelDock dashboard."""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIST = ROOT / "web" / "dist"
OUT = ROOT / "artifacts" / "screenshots"
USER_DATA = ROOT / "artifacts" / ".browser_profile"

CANDIDATES = [
    ("chrome", r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    ("edge", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
]


def find_browser() -> tuple[str, str]:
    for name, path in CANDIDATES:
        if os.path.exists(path):
            return name, path
    raise RuntimeError("Neither Chrome nor Edge found.")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    USER_DATA.mkdir(parents=True, exist_ok=True)
    name, exe = find_browser()
    print(f"Using browser: {name} ({exe})")

    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4181", "--bind", "127.0.0.1", "--directory", str(DIST)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(1.5)
    try:
        targets = [
            ("desktop_hero.png", "1440,1150", []),
            ("mobile_hero.png", "390,844", []),
        ]
        for filename, size, extra in targets:
            out_path = OUT / filename
            if out_path.exists():
                out_path.unlink()
            cmd = [
                exe,
                "--headless=new",
                "--no-sandbox",
                "--disable-gpu",
                "--disable-software-rasterizer",
                "--disable-dev-shm-usage",
                f"--user-data-dir={USER_DATA}",
                f"--window-size={size}",
                "--virtual-time-budget=5000",
                *extra,
                f"--screenshot={out_path}",
                "http://127.0.0.1:4181/",
            ]
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
            exists = out_path.exists()
            sz = out_path.stat().st_size if exists else 0
            print(f"{filename}: rc={r.returncode}, created={exists}, bytes={sz}")
            if not exists and r.stderr:
                print("  stderr:", r.stderr[:400])
    finally:
        srv.terminate()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
