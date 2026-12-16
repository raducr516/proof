"""Optional local end-to-end demo. Requires existing Python Playwright + Chromium."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

DEMO = Path(__file__).resolve().parent
CLI = DEMO.parent / "skills/proof/scripts/proof.mjs"


def verify(root, run, blocked):
    def git(*args):
        subprocess.run(["git", *args], cwd=root, check=True)

    def proof(*args, expected=0):
        proc = subprocess.run(["node", CLI, *args], cwd=root, capture_output=True, text=True)
        if proc.returncode != expected:
            raise RuntimeError(proc.stdout + proc.stderr)
        return json.loads(proc.stdout)

    def save(name, value):
        (run / name).write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")

    original = (DEMO / "index.html").read_text(encoding="utf-8")
    page_file = root / "index.html"
    page_file.write_text(original.replace('<div class="panel">Panel</div>', ''), encoding="utf-8")
    shutil.copyfile(DEMO / "smoke.test.mjs", root / "smoke.test.mjs")
    git("init", "-q")
    git("add", "-f", ".")
    git("-c", "user.name=Proof", "-c", "user.email=demo@example.invalid", "commit", "-qm", "Base")
    if blocked:
        page_file.write_text(original, encoding="utf-8")

    save("brief.json", {
        "run": run.name, "ui": True, "base": "HEAD", "level": "standard",
        "pdf": "issues", "evidence": "selected",
        "scope": "Only change index.html", "allowedPaths": ["index.html"],
        "requirements": [
            {"id": "R1", "quote": "Reject abc", "expect": "Show Invalid email on desktop"},
            {"id": "R2", "quote": "Keep the saved address", "expect": "Email survives desktop reload"},
            {"id": "R3", "quote": "Save on mobile", "expect": "Save receives a normal click"}
        ]
    })
    proof("init", run)
    proof("exec", run, "--", "node", "--test", "smoke.test.mjs")
    rows = []

    def record(key, ok, action, actual, image=None):
        name = key.lower()+".txt"
        (run / name).write_text(action+"\n"+actual+"\n", encoding="utf-8")
        row = dict(id=key, status="PASS" if ok else "FAIL", action=action, actual=actual, file=name)
        if image:
            row["screenshot"] = image
        rows.append(row)

    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height, key in [(1440, 900, "DESKTOP"), (390, 844, "MOBILE")]:
            context = browser.new_context(viewport={"width": width, "height": height})
            page = context.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.goto(page_file.as_uri())
            email = page.get_by_label("Email")
            button = page.get_by_role("button", name="Save")
            address = "test@example.invalid"
            if key == "DESKTOP":
                email.fill("abc")
                button.click()
                message = page.locator("output").inner_text()
                record("R1", message == "Invalid email", "Save abc", message)
            email.fill(address)
            try:
                button.click(timeout=2000)
                actual = page.locator("output").inner_text()
            except PlaywrightTimeout as error:
                if "intercepts pointer events" not in str(error):
                    raise
                actual = "Panel intercepts the Save click"
            ok = actual == "Saved"
            image = key.lower()+".png"
            page.screenshot(path=run / image)
            record(key, ok, f"Click Save at {width} × {height}", actual, image)
            if key == "DESKTOP":
                page.reload()
                value = email.input_value()
                record("R2", value == address, "Save test@example.invalid, then reload", value or "Empty")
            else:
                record("R3", ok, "Enter test@example.invalid and click Save", actual)
            context.close()
        browser.close()
    record("CONSOLE", not errors, "Monitor both contexts from navigation", str(len(errors))+" errors")
    save("observations.json", {"run": run.name, "rows": rows})
    exit_code = 1 if blocked else 0
    report = proof(run, "--html", "--md", expected=exit_code)
    status = {row["id"]: row["status"] for row in report["rows"]}
    for key in ["R1", "R2", "R3", "DESKTOP", "MOBILE", "CONSOLE", "SUITE", "SCOPE"]:
        if status[key] != ("FAIL" if blocked and key in ["R3", "MOBILE"] else "PASS"):
            raise RuntimeError(report)
    saved = proof("replay", run, expected=exit_code)
    if saved["rows"] != report["rows"]:
        raise RuntimeError("Replayed evidence differs")
    print(report["status"], run, report["files"], report["warnings"])


if __name__ == "__main__":
    for blocked in [False, True]:
        with tempfile.TemporaryDirectory() as app:
            verify(Path(app), Path(tempfile.mkdtemp(prefix="proof-demo-")), blocked)
