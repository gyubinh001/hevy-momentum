#!/usr/bin/env python3
"""Local UI smoke test for Momentum's demo mode (no network, no Hevy account).

Serves app/ on a loopback port, opens it in Chromium (Playwright), clicks
"Preview with demo data" and checks the rendered board.
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app")

EXE = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
ENV = dict(os.environ)
ENV["LD_LIBRARY_PATH"] = (
    "/workspace/work/chromedeps/usr/lib/x86_64-linux-gnu:/workspace/work/chromedeps/lib/x86_64-linux-gnu:"
    + ENV.get("LD_LIBRARY_PATH", "")
)

def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port

def main():
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "evidence")
    os.makedirs(out_dir, exist_ok=True)
    httpd, port = serve()
    base = f"http://127.0.0.1:{port}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=EXE, env=ENV)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console",
            lambda m: errors.append(m.text)
            if m.type == "error" and "404" not in m.text  # /api/me 404 is expected on this static test server
            else None,
        )

        page.goto(base)
        page.wait_for_selector("#landing:not([hidden])")
        page.screenshot(path=os.path.join(out_dir, "ui_landing_desktop.png"))

        page.click("#demo-btn")
        page.wait_for_selector("#board .lift")
        lifts = page.locator("#board .lift").count()
        chips = page.locator("#board .chip").all_inner_texts()
        moves = page.locator("#moves .move").count()
        tiles = page.locator("#tiles .tile").count()
        title = page.locator("#dash-title").inner_text()
        page.screenshot(path=os.path.join(out_dir, "ui_demo_desktop.png"), full_page=True)

        # mobile viewport
        m = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        m.goto(base + "#demo")
        m.wait_for_selector("#board .lift")
        m.screenshot(path=os.path.join(out_dir, "ui_demo_mobile.png"), full_page=True)

        browser.close()
    httpd.shutdown()

    result = {
        "lifts": lifts,
        "status_chips": chips,
        "moves": moves,
        "tiles": tiles,
        "title": title,
        "errors": errors,
        "ok": lifts == 6 and moves == 5 and tiles == 5 and not errors,
    }
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(0 if result["ok"] else 1)

if __name__ == "__main__":
    main()
