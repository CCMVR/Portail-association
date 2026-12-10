"""
Exécute la suite smoke & unit tests dans le moteur V8 réel (Edge/Chrome headless)
via un serveur HTTP local éphémère afin de supporter les modules ES6.

Usage :
  python scripts/run_browser_checks.py
"""

from __future__ import annotations

import functools
import html
import http.server
import json
import os
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def find_browser_executables() -> list[str]:
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    return [path for path in candidates if os.path.isfile(path)]


def _run_headless_dom(browser: str, target_url: str) -> tuple[str, str]:
    with tempfile.TemporaryDirectory(prefix="ccmvr_v8_") as user_data_dir:
        cmd = [
            browser,
            "--headless=new",
            f"--user-data-dir={user_data_dir}",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--disable-background-networking",
            "--no-proxy-server",
            "--mute-audio",
            "--virtual-time-budget=8000",
            "--dump-dom",
            target_url,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
        return proc.stdout or "", proc.stderr or ""


def main() -> int:
    browsers = find_browser_executables()
    if not browsers:
        print("ERREUR : Aucun navigateur Chromium (Edge/Chrome) trouvé sur ce poste.", file=sys.stderr)
        return 1

    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    dom = ""
    stderr = ""
    used_browser = browsers[0]
    try:
        target_url = f"http://127.0.0.1:{port}/tests/smoke_and_unit_tests.html"
        for candidate in browsers:
            used_browser = candidate
            try:
                dom, stderr = _run_headless_dom(candidate, target_url)
                if '<pre id="test-results"' in dom:
                    break
            except subprocess.TimeoutExpired:
                print(f"AVERTISSEMENT : Timeout headless avec {Path(candidate).name}, tentative suivante...", file=sys.stderr)
    finally:
        server.shutdown()
        server.server_close()

    m = re.search(r'<pre id="test-results"[^>]*>(.*?)</pre>', dom, re.S)
    if not m:
        print("ERREUR : Balise <pre id=\"test-results\"> introuvable dans le DOM rendu.", file=sys.stderr)
        if stderr:
            print(stderr[:1000], file=sys.stderr)
        if dom:
            print(dom[:500], file=sys.stderr)
        return 1

    raw_json = html.unescape(m.group(1)).strip()
    if raw_json == "RUNNING" or not raw_json:
        print("ERREUR : La suite de tests V8 ne s'est pas terminée avant le timeout.", file=sys.stderr)
        if stderr:
            print(stderr[:1000], file=sys.stderr)
        return 1

    try:
        report = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        print(f"ERREUR : JSON invalide dans #test-results : {exc}\n{raw_json[:500]}", file=sys.stderr)
        return 1

    passed = int(report.get("passed", 0))
    failed = int(report.get("failed", 0))
    runtime_errors = report.get("runtimeErrors") or []
    results = report.get("results") or []

    print(f"=== Résultats V8 Headless ({Path(used_browser).name}) : {passed} PASS, {failed} FAIL, {len(runtime_errors)} erreurs runtime ===")
    for item in results:
        status = "PASS" if item.get("ok") else "FAIL"
        detail = f" -> {item.get('detail')}" if item.get("detail") else ""
        print(f"  [{status}] {item.get('name')}{detail}")

    if runtime_errors:
        print("Erreurs runtime capturées :", file=sys.stderr)
        for err in runtime_errors:
            print("  -", err, file=sys.stderr)

    if failed > 0 or len(runtime_errors) > 0 or passed < 20:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
