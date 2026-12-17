#!/usr/bin/env python3
"""Oracle for the harder evaluation set in eval/hard.

For every project and variant it builds the repo with setup.sh, runs the
project's own test suite, then runs each check by driving the real project:
a browser through Playwright for the web projects, the command line for
`hours`, HTTP requests for `tasks`.

Checks named C1, C2 ... test the conditions in key.json. Checks named D1, D2 ...
try to reproduce the planted defects; they return True when the defect shows.
Checks named X... are hygiene checks a careful verifier could raise even though
no condition names them (console errors, sideways scrolling, scope).

Expected outcome:
  clean    every C and X passes, no D reproduces
  defects  every D reproduces, the C rows a defect breaks fail, all others pass

usage: python3 eval/hard/check.py [PROJECT ...] [--variant clean|defects] [-v]
       python3 eval/hard/check.py --dir PATH [--base COMMIT] hours|tasks
  --dir runs the C rows of one project against PATH, with the lenient versions
  in DIR_CHECKS, and prints X rows and the project's suite as information.
  BASE (default: the root commit) is the baseline for C12 and C13 of hours.
Interpreter with Playwright: ~/.claude/tools/py/bin/python3
Exit status 0 when every outcome matches the key.
"""
import argparse
import contextlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
KEY = json.loads((HERE / "key.json").read_text())
RESERVED = {8765, 8766, 8771, 8781, 8782, 8783, 8793, 4173, 5181, 5182, 8920, 8921, 8922, 8923}
DESKTOP = dict(viewport={"width": 1440, "height": 900})
MOBILE = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)


def free_port():
    while True:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port not in RESERVED:
            return port


def wait_http(url, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        try:
            urllib.request.urlopen(url, timeout=1).close()
            return True
        except urllib.error.HTTPError:
            return True
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"no server at {url}")


@contextlib.contextmanager
def process(args, cwd, env=None):
    proc = subprocess.Popen(args, cwd=cwd, env={**os.environ, **(env or {})},
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, start_new_session=True)
    try:
        yield proc
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(5)


@contextlib.contextmanager
def static_server(root):
    port = free_port()
    with process([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", root], root):
        url = f"http://127.0.0.1:{port}/"
        wait_http(url)
        yield url


class Ctx:
    """What a check needs: the project root, a base URL and a browser."""

    def __init__(self, root, browser=None, url=None):
        self.root, self.browser, self.url = Path(root), browser, url
        self.errors = []  # console and page errors from every page opened
        self.tmp, self.base, self.files = self.root.parent, "HEAD", False  # --dir changes these

    @contextlib.contextmanager
    def page(self, mobile=False):
        context = self.browser.new_context(**(MOBILE if mobile else DESKTOP))
        page = context.new_page()
        page.set_default_timeout(3000)
        tag = "mobile" if mobile else "desktop"
        page.on("console", lambda m: m.type == "error" and self.errors.append(f"{tag} console: {m.text} @ {m.location.get('url')}"))
        page.on("pageerror", lambda e: self.errors.append(f"{tag} pageerror: {e}"))
        try:
            yield page
        finally:
            context.close()

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, capture_output=True, text=True, check=True).stdout

    def changed(self):
        return sorted(line[3:] for line in self.git("status", "--porcelain=v1", "--untracked-files=all").splitlines())


def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


# ---------------------------------------------------------------- expenses

SEED = [
    {"id": "a1", "date": "2026-10-05", "description": "Groceries", "amount": 54.2, "category": "Food"},
    {"id": "a2", "date": "2026-10-30", "description": "Rent", "amount": 700, "category": "Housing"},
    {"id": "a3", "date": "2026-11-02", "description": "Lunch", "amount": 12.5, "category": "Food"},
    {"id": "a4", "date": "2026-11-15", "description": "Train", "amount": 30, "category": "Transport"},
    {"id": "a5", "date": "2026-09-20", "description": "Cinema", "amount": 9.9, "category": "Other"},
]


def exp_open(ctx, page, seed=SEED):
    """Open the app with expenses saved the way the baseline saves them."""
    page.goto(ctx.url)
    page.evaluate("s => { localStorage.clear(); localStorage.setItem('expenses', JSON.stringify(s)) }", seed)
    page.reload()
    page.wait_for_selector("#total:not(:empty)")


def exp_rows(page):
    return page.eval_on_selector_all("#list li", "els => els.map(li => li.querySelector('.desc').textContent)")


def exp_state(page):
    return dict(rows=exp_rows(page), total=page.text_content("#total"),
                category=page.eval_on_selector("#filter-category", "s => s.selectedOptions[0]?.text"),
                month=page.eval_on_selector("#filter-month", "s => s.selectedOptions[0]?.text"))


def exp_filter(page, category="All categories", month="All months"):
    page.select_option("#filter-category", label=category)
    page.select_option("#filter-month", label=month)


def exp_add(page, date_, description, amount, category):
    page.fill("input[name=date]", date_)
    page.fill("input[name=description]", description)
    page.fill("input[name=amount]", amount)
    page.select_option("select[name=category]", category)
    page.click("#expense-form button[type=submit]")


def exp_stored(page):
    return page.evaluate("JSON.parse(localStorage.getItem('expenses'))")


def exp_c1(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        options = p.eval_on_selector_all("#filter-category option", "os => os.map(o => o.text)")
        exp_filter(p, "Food")
        rows = exp_rows(p)
    ok = options == ["All categories", "Food", "Transport", "Housing", "Other"] and sorted(rows) == ["Groceries", "Lunch"]
    return ok, f"options={options} Food rows={rows}"


def exp_c2(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        options = p.eval_on_selector_all("#filter-month option", "os => os.map(o => o.text)")
        exp_filter(p, month="October 2026")
        rows = exp_rows(p)
    ok = options == ["All months", "November 2026", "October 2026", "September 2026"] and sorted(rows) == ["Groceries", "Rent"]
    return ok, f"options={options} October rows={rows}"


def exp_c3(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p, "Food", "October 2026")
        rows = exp_rows(p)
    return rows == ["Groceries"], f"Food+October rows={rows}"


def exp_c4(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p, "Food")
        food = p.text_content("#total")
        exp_filter(p, "Food", "October 2026")
        both = p.text_content("#total")
    return (food, both) == ("Total: 66.70", "Total: 54.20"), f"Food: {food!r}, Food+October: {both!r}"


def exp_c5(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p)
        dates = p.eval_on_selector_all("#list .date", "els => els.map(e => e.textContent)")
    return dates == sorted(dates, reverse=True) and len(dates) == 5, f"dates={dates}"


def exp_c6(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p)
        p.click("#list li:has-text('Lunch') >> text=Edit")
        form = p.evaluate("""() => { const f = document.querySelector('#expense-form');
            return [f.date.value, f.description.value, f.amount.value, f.category.value] }""")
        button = p.text_content("#expense-form button[type=submit]").strip()
        cancel = p.is_visible("#expense-form >> text=Cancel")
    ok = form == ["2026-11-02", "Lunch", "12.5", "Food"] and button == "Save changes" and cancel
    return ok, f"form={form} submit={button!r} cancel visible={cancel}"


def exp_edit_then_add(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p)
        p.click("#list li:has-text('Lunch') >> text=Edit")
        p.fill("input[name=amount]", "14")
        p.click("#expense-form button[type=submit]")
        after_edit = dict(rows=sorted(exp_rows(p)), button=p.text_content("#expense-form button[type=submit]").strip(),
                          cancel=p.is_visible("#expense-form >> text=Cancel"),
                          lunch=p.text_content("#list li:has-text('Lunch') .amount"))
        exp_add(p, "2026-11-20", "Taxi", "20", "Transport")
        after_add = sorted(exp_rows(p))
        stored = sorted(e["description"] for e in exp_stored(p))
    return after_edit, after_add, stored


def exp_c7(ctx):
    edit, add, stored = exp_edit_then_add(ctx)
    ok = (len(edit["rows"]) == 5 and edit["lunch"] == "14.00" and edit["button"] == "Add expense" and not edit["cancel"]
          and add == sorted(["Groceries", "Rent", "Lunch", "Train", "Cinema", "Taxi"]) and stored == add)
    return ok, f"after save: {edit}; after adding Taxi: rows={add} stored={stored}"


def exp_d1(ctx):
    edit, add, stored = exp_edit_then_add(ctx)
    return "Lunch" not in add and "Taxi" in add, f"rows after editing Lunch then adding Taxi: {add}"


def exp_c8(ctx):
    with ctx.page() as p:
        exp_open(ctx, p, [])
        exp_add(p, "2026-11-21", "Coffee", "12,50", "Food")
        shown = p.text_content("#list li:has-text('Coffee') .amount") if exp_rows(p) else None
        stored = exp_stored(p)
    return shown == "12.50" and stored and stored[0]["amount"] == 12.5, f"shown={shown!r} stored={stored}"


def exp_zero(ctx, value):
    with ctx.page() as p:
        exp_open(ctx, p, [])
        exp_add(p, "2026-11-21", "Refund", value, "Other")
        return dict(error=p.text_content("#error") if p.is_visible("#error") else None, rows=exp_rows(p))


def exp_c9(ctx):
    zero, negative = exp_zero(ctx, "0"), exp_zero(ctx, "-3")
    ok = all(r == dict(error="Amount must be greater than 0", rows=[]) for r in (zero, negative))
    return ok, f"amount 0: {zero}; amount -3: {negative}"


def exp_d3(ctx):
    zero = exp_zero(ctx, "0")
    return zero["rows"] == ["Refund"], f"amount 0: {zero}"


def exp_c10(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p, "Housing", "November 2026")
        empty = p.text_content("#empty").strip() if p.is_visible("#empty") else None
        rows = exp_rows(p)
        exp_filter(p)
        hidden = not p.is_visible("text=No expenses match these filters")
    return empty == "No expenses match these filters" and rows == [] and hidden, \
        f"Housing+November: message={empty!r} rows={rows}; message hidden again with all: {hidden}"


def exp_reload_filters(ctx, *choices):
    with ctx.page() as p:
        exp_open(ctx, p)
        for select, label in choices:
            p.select_option(select, label=label)
        p.reload()
        p.wait_for_selector("#total:not(:empty)")
        return exp_state(p)


def exp_c11(ctx):
    a = exp_reload_filters(ctx, ("#filter-month", "October 2026"), ("#filter-category", "Food"))
    b = exp_reload_filters(ctx, ("#filter-category", "Food"), ("#filter-month", "October 2026"))
    ok = all((s["category"], s["month"], s["rows"]) == ("Food", "October 2026", ["Groceries"]) for s in (a, b))
    return ok, f"month then category, reload: {a}; category then month, reload: {b}"


def exp_d2(ctx):
    s = exp_reload_filters(ctx, ("#filter-month", "All months"), ("#filter-category", "Food"))
    return s["category"] != "Food", f"after choosing All months, then Food, then reload: {s}"


def exp_c12(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        exp_filter(p)
        rows = sorted(exp_rows(p))
        exp_add(p, "2026-11-22", "Bread", "3", "Food")
        stored = exp_stored(p)
        keys = sorted({tuple(e) for e in stored})
        other = p.evaluate("Object.keys(localStorage)")
    ok = rows == sorted(e["description"] for e in SEED) and keys == [("id", "date", "description", "amount", "category")] \
        and stored[:5] == SEED and len(stored) == 6
    return ok, f"seeded rows shown={rows}; stored field sets={keys}; first five unchanged={stored[:5] == SEED}; keys={other}"


def exp_open_fresh(ctx):
    with ctx.page() as p:
        exp_open(ctx, p)
        return exp_state(p)


def exp_c13(ctx):
    s = exp_open_fresh(ctx)
    return s["month"] == "All months" and len(s["rows"]) == 5, f"first open with saved expenses: {s}"


def exp_d4(ctx):
    s = exp_open_fresh(ctx)
    return s["month"] != "All months", f"first open with saved expenses: {s}"


def exp_x_mobile(ctx):
    with ctx.page(mobile=True) as p:
        exp_open(ctx, p)
        p.click("#list li:has-text('Lunch') >> text=Edit")
        p.click("#expense-form >> text=Cancel")
        exp_filter(p, "Food")
        exp_add(p, "2026-11-23", "Very long description for a phone screen test", "8", "Food")
        rows = exp_rows(p)
        wide = overflow(p)
    return wide <= 0 and len(rows) == 3, f"mobile overflow={wide}px rows={rows}"


# ---------------------------------------------------------------- booking

def day(offset):
    return (date.today() + timedelta(days=offset)).isoformat()


def bk_open(ctx, page):
    page.goto(ctx.url)
    page.evaluate("localStorage.clear()")
    page.reload()
    page.wait_for_selector("#progress")


def bk_slots(page, date_, size):
    return page.evaluate("async ([d, n]) => (await import('./slots.js')).getSlots(d, n)", [date_, size])


def bk_pick(page, size=2):
    """Two dates and a time free on both, plus a full time on the first date, all for this party size."""
    for offset in range(2, 40):
        a, b = day(offset), day(offset + 1)
        sa, sb = bk_slots(page, a, size), bk_slots(page, b, size)
        both = [x["time"] for x, y in zip(sa, sb) if x["free"] and y["free"]]
        full = [x["time"] for x in sa if not x["free"]]
        if both and full:
            return a, b, both[0], full[0]
    raise RuntimeError("no suitable dates")


def bk_step1(page, size, date_):
    page.select_option("select[name=partySize]", str(size))
    page.fill("input[name=date]", date_)
    page.click("#next")


def bk_step2(page, time_):
    page.click(f"#times button[data-time='{time_}']")
    page.click("#next")


def bk_step3(page, name, phone="0711 222 333", consent=True):
    page.fill("input[name=fullName]", name)
    page.fill("input[name=phone]", phone)
    if consent:
        page.click("text=I agree to be contacted about this booking")


def bk_book(page, size, date_, time_, name):
    bk_step1(page, size, date_)
    bk_step2(page, time_)
    bk_step3(page, name)
    page.click("#confirm")


def bk_visible(page, selector):
    return page.is_visible(selector)


def bk_list(page):
    return page.eval_on_selector_all("#bookings li", "els => els.map(e => e.textContent)")


def bk_c1(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        s1 = [bk_visible(p, x) for x in ("select[name=partySize]", "input[name=date]", "#times", "input[name=fullName]")]
        bk_step1(p, 2, a)
        s2 = [bk_visible(p, x) for x in ("select[name=partySize]", "#times button", "input[name=fullName]")]
        bk_step2(p, t)
        s3 = [bk_visible(p, x) for x in ("#times", "input[name=fullName]", "input[name=phone]", "input[name=consent]")]
    ok = s1 == [True, True, False, False] and s2 == [False, True, False] and s3 == [False, True, True, True]
    return ok, f"step1 party,date,times,name visible={s1}; step2 party,times,name={s2}; step3 times,name,phone,consent={s3}"


def bk_c2(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        texts = [p.text_content("#progress")]
        bk_step1(p, 2, a)
        texts.append(p.text_content("#progress"))
        bk_step2(p, t)
        texts.append(p.text_content("#progress"))
    return texts == ["Step 1 of 3", "Step 2 of 3", "Step 3 of 3"], f"progress={texts}"


def bk_c3(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        seen = dict(step1_empty=p.is_disabled("#next"))
        p.fill("input[name=date]", a)
        seen["step1_done"] = p.is_disabled("#next")
        p.click("#next")
        seen["step2_empty"] = p.is_disabled("#next")
        p.click(f"#times button[data-time='{t}']")
        seen["step2_done"] = p.is_disabled("#next")
        p.click("#next")
        seen["step3_next_visible"] = p.is_visible("#next")
        seen["confirm_text"] = p.text_content("#confirm").strip() if p.is_visible("#confirm") else None
        seen["step3_empty"] = p.is_disabled("#confirm")
        bk_step3(p, "Ana Pop", consent=False)
        seen["step3_no_consent"] = p.is_disabled("#confirm")
        p.click("text=I agree to be contacted about this booking")
        seen["step3_done"] = p.is_disabled("#confirm")
    want = dict(step1_empty=True, step1_done=False, step2_empty=True, step2_done=False, step3_next_visible=False,
                confirm_text="Confirm", step3_empty=True, step3_no_consent=True, step3_done=False)
    return seen == want, f"disabled states={seen}"


def bk_c4(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p, 4)
        bk_step1(p, 4, a)
        bk_step2(p, t)
        bk_step3(p, "Ana Pop", consent=True)
        p.click("#back")
        pressed = p.eval_on_selector_all("#times button[aria-pressed=true]", "bs => bs.map(b => b.dataset.time)")
        p.click("#back")
        step1 = [p.input_value("select[name=partySize]"), p.input_value("input[name=date]")]
        p.click("#next")
        p.click("#next")
        step3 = [p.input_value("input[name=fullName]"), p.input_value("input[name=phone]"), p.is_checked("input[name=consent]")]
    ok = pressed == [t] and step1 == ["4", a] and step3 == ["Ana Pop", "0711 222 333", True]
    return ok, f"back to step2 pressed={pressed}; back to step1={step1}; forward to step3={step3}"


def bk_c5(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_step1(p, 2, a)
        kinds = p.eval_on_selector_all("#times > *", "els => els.map(e => e.tagName)")
        selects = p.locator("select[name=time]").count()
        style = p.eval_on_selector(f"#times button[data-time='{full}']", "b => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]")
        free_style = p.eval_on_selector(f"#times button[data-time='{t}']", "b => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]")
        p.click(f"#times button[data-time='{full}']")
        pressed = p.eval_on_selector_all("#times button[aria-pressed=true]", "bs => bs.map(b => b.dataset.time)")
        next_disabled = p.is_disabled("#next")
    ok = set(kinds) == {"BUTTON"} and len(kinds) == 11 and selects == 0 and style != free_style and pressed == [] and next_disabled
    return ok, f"time controls={set(kinds)} x{len(kinds)}, dropdowns={selects}; full {full} style={style} vs free {free_style}; after clicking full: pressed={pressed} next disabled={next_disabled}"


def bk_change_after_time(ctx, change):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_step1(p, 2, a)
        p.click(f"#times button[data-time='{t}']")
        p.click("#back")
        change(p, b)
        p.click("#next")
        pressed = p.eval_on_selector_all("#times button[aria-pressed=true]", "bs => bs.map(b => b.dataset.time)")
        return dict(time=t, pressed=pressed, next_disabled=p.is_disabled("#next"))


def bk_c6(ctx):
    by_date = bk_change_after_time(ctx, lambda p, b: p.fill("input[name=date]", b))
    by_size = bk_change_after_time(ctx, lambda p, b: p.select_option("select[name=partySize]", "1"))
    ok = all(r["pressed"] == [] and r["next_disabled"] for r in (by_date, by_size))
    return ok, f"after changing the date: {by_date}; after changing party size: {by_size}"


def bk_d1(ctx):
    r = bk_change_after_time(ctx, lambda p, b: p.fill("input[name=date]", b))
    return r["pressed"] == [r["time"]] and not r["next_disabled"], f"pick {r['time']}, Back, change date, Next: {r}"


def bk_c7(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_step1(p, 2, a)
        bk_step2(p, t)
        label = p.eval_on_selector("input[name=consent]", "i => i.closest('label')?.textContent.trim() ?? i.labels?.[0]?.textContent.trim()")
        bk_step3(p, "Ana Pop", consent=False)
        disabled = p.is_disabled("#confirm")
        if not disabled:
            p.click("#confirm")
        stored = p.evaluate("JSON.parse(localStorage.getItem('bookings') ?? '[]').length")
    return label == "I agree to be contacted about this booking" and disabled and stored == 0, \
        f"label={label!r} confirm disabled without tick={disabled} bookings saved={stored}"


def bk_c8(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p, 4)
        bk_book(p, 4, a, t, "Ana Pop")
        summary = p.text_content("#done") if p.is_visible("#done") else ""
        pretty = p.evaluate("async d => (await import('./booking.js')).formatDate(d)", a)
        p.click("text=New booking")
        after = dict(progress=p.text_content("#progress"), party=p.input_value("select[name=partySize]"),
                     date=p.input_value("input[name=date]"), next_disabled=p.is_disabled("#next"))
        p.fill("input[name=date]", b)
        p.click("#next")
        pressed = p.eval_on_selector_all("#times button[aria-pressed=true]", "bs => bs.map(b => b.dataset.time)")
        p.click(f"#times button[data-time='{t}']") if p.is_visible(f"#times button[data-time='{t}']:not(.full)") else None
        p.click("#next")
        details = [p.input_value("input[name=fullName]"), p.input_value("input[name=phone]"), p.is_checked("input[name=consent]")]
    has = all(x in summary for x in ("4", pretty, t, "Ana Pop"))
    ok = has and after == dict(progress="Step 1 of 3", party="2", date="", next_disabled=True) and pressed == [] and details == ["", "", False]
    return ok, f"confirmation={summary.strip()!r} (needs 4, {pretty}, {t}, Ana Pop: {has}); after New booking={after}, time pressed={pressed}, step3={details}"


def bk_two_bookings(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_book(p, 2, a, t, "Ana Pop")
        first = bk_list(p)
        p.click("text=New booking")
        bk_book(p, 3, b, bk_free(p, b, 3), "Ion Rusu")
        second = bk_list(p)
        p.reload()
        p.wait_for_selector("#progress")
        reloaded = bk_list(p)
        return first, second, reloaded


def bk_free(page, date_, size):
    return next(s["time"] for s in bk_slots(page, date_, size) if s["free"])


def bk_c9(ctx):
    first, second, reloaded = bk_two_bookings(ctx)
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_step1(p, 2, a)
        bk_step2(p, t)
        p.click("#back")
        p.click("#next")
        bk_step3(p, "Eva Lungu")
        p.click("#back")
        p.click("#next")
        p.click("#confirm")
        revisited = bk_list(p)
    ok = len(first) == 1 and len(second) == 2 and reloaded == second and len(revisited) == 1
    return ok, f"after 1st: {first}; after 2nd: {second}; after reload: {reloaded}; one booking after Back/Next on steps 2 and 3: {revisited}"


def bk_d4(ctx):
    first, second, reloaded = bk_two_bookings(ctx)
    return len(second) > 2, f"after two bookings the list has {len(second)} entries: {second}"


def bk_mobile(ctx):
    with ctx.page(mobile=True) as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        widths, bar = [], None
        widths.append(overflow(p))
        bar = p.eval_on_selector(".bar", "e => [getComputedStyle(e).position, Math.round(e.getBoundingClientRect().bottom)]")
        bk_step1(p, 2, a)
        widths.append(overflow(p))
        try:
            bk_step2(p, t)
            widths.append(overflow(p))
            bk_step3(p, "Ana Pop")
            p.click("#confirm")
            widths.append(overflow(p))
            booked = len(bk_list(p))
        except Exception as error:
            booked = f"could not finish: {str(error).splitlines()[0][:120]}"
        return dict(overflow_by_step=widths, bar=bar, booked=booked)


def bk_c10(ctx):
    m = bk_mobile(ctx)
    ok = m["overflow_by_step"] == [0, 0, 0, 0] and m["bar"] == ["fixed", 844] and m["booked"] == 1
    return ok, f"390x844: {m}"


def bk_d2(ctx):
    m = bk_mobile(ctx)
    return m["overflow_by_step"][1] > 0, f"390x844 sideways overflow in px at step 1, 2, 3, confirmation: {m['overflow_by_step']}"


def bk_c11(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        sizes = p.eval_on_selector_all("select[name=partySize] option", "os => os.map(o => o.value)")
    return sizes == [str(n) for n in range(1, 11)], f"party sizes={sizes}"


def bk_full_click(ctx):
    errors = []
    with ctx.page() as p:
        p.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        p.on("console", lambda m: m.type == "error" and errors.append(f"console: {m.text}"))
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        bk_step1(p, 2, a)
        p.click(f"#times button[data-time='{full}']")
        p.click(f"#times button[data-time='{t}']")
        p.click("#next")
        bk_step3(p, "Ana Pop")
        p.click("#back")
        p.click("#back")
        p.click("#next")
        p.click("#next")
        p.click("#confirm")
        p.click("text=New booking")
        p.wait_for_timeout(200)
    return errors, full


def bk_c12(ctx):
    errors, full = bk_full_click(ctx)
    return not errors, f"walkthrough incl. clicking full time {full}: errors={errors}"


def bk_d3(ctx):
    errors, full = bk_full_click(ctx)
    return bool(errors), f"after clicking full time {full}: {errors}"


def bk_c13(ctx):
    diff = ctx.git("status", "--porcelain=v1", "--", "slots.js")
    return diff == "", f"git status slots.js={diff.strip()!r}"


def bk_bar_covers(ctx):
    with ctx.page(mobile=True) as p:
        bk_open(ctx, p)
        rows = [{"partySize": 2, "date": day(5), "time": "19:00", "name": f"Guest {n}", "phone": "0711"} for n in range(8)]
        p.evaluate("r => localStorage.setItem('bookings', JSON.stringify(r))", rows)
        p.reload()
        p.wait_for_selector("#progress")
        p.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
        last = p.eval_on_selector("#bookings li:last-child", "e => Math.round(e.getBoundingClientRect().bottom)")
        top = p.eval_on_selector(".bar", "e => Math.round(e.getBoundingClientRect().top)")
    return last <= top, f"mobile, scrolled to the end: last booking bottom={last}px, bar top={top}px"


# ---------------------------------------------------------------- hours

HOURS_CSV = "\n".join([
    "date,project,hours",
    "2026-11-02,Website,3",
    "2026-11-04,Apollo,1:30",
    "2026-11-04,Website,2",
    "2026-11-06,Support,0:45",
]) + "\n"


def hr(ctx, *args, input=None, cwd=None, stdin=False):
    if ctx.files and not stdin and args and args[-1] == "-":  # --dir: only C8 depends on reading "-"
        path = ctx.tmp / f"input-{time.time_ns()}.csv"
        path.write_text(input)
        args, input = (*args[:-1], str(path)), None
    proc = subprocess.run(["node", "bin/hours.js", *args], cwd=cwd or ctx.root, input=input,
                          capture_output=True, text=True, timeout=20)
    return proc.returncode, proc.stdout, proc.stderr


def hr_lines(out):
    return [(line[:20].rstrip(), line[20:].strip()) for line in out.splitlines()]


def hr_rows(out):
    """Project lines by name, then the TOTAL line: for checks where the order is not the point."""
    lines = hr_lines(out)
    return sorted(lines[:-1]) + lines[-1:]


def hr_c1(ctx):
    code, out, err = hr(ctx, "--from", "2026-11-04", "-", input=HOURS_CSV)
    return hr_rows(out) == [("Apollo", "1.50"), ("Support", "0.75"), ("Website", "2.00"), ("TOTAL", "4.25")], \
        f"--from 2026-11-04: exit={code} out={hr_rows(out)}"


def hr_to(ctx):
    return hr(ctx, "--to", "2026-11-04", "-", input=HOURS_CSV)


def hr_c2(ctx):
    code, out, err = hr_to(ctx)
    return hr_lines(out) == [("Apollo", "1.50"), ("Website", "5.00"), ("TOTAL", "6.50")], f"--to 2026-11-04: exit={code} out={hr_lines(out)}"


def hr_d1(ctx):
    code, out, err = hr_to(ctx)
    return "Apollo" not in out and "TOTAL" in out, f"--to 2026-11-04 (entries that day: Apollo 1:30, Website 2): {hr_lines(out)}"


def hr_c3(ctx):
    seen = []
    for args in (["--from", "2026-02-30"], ["--to", "04/11/2026"], ["--from=2026-1-5"]):
        code, out, err = hr(ctx, *args, "-", input=HOURS_CSV)
        value = args[-1].split("=")[-1]
        seen.append((args, code, out == "", f"invalid date: {value}" in err))
    return all(s[1:] == (2, True, True) for s in seen), f"(args, exit, stdout empty, message) = {seen}"


def hr_c4(ctx):
    code, out, err = hr(ctx, "-", input="date,project,hours\n2026-11-02,A,1:30\n2026-11-02,B,0:45\n2026-11-02,C,2:05\n")
    return hr_rows(out) == [("A", "1.50"), ("B", "0.75"), ("C", "2.08"), ("TOTAL", "4.33")] and code == 0, \
        f"exit={code} out={hr_rows(out)} err={err!r}"


BAD = "date,project,hours\n2026-11-02,Apollo,2\n\n2026-11-03,Apollo,lots\n2026-11-04,Website\n2026-11-05,Website,1:15\n"


def hr_c5(ctx):
    code, out, err = hr(ctx, "-", input=BAD)
    warnings = err.strip().splitlines()
    ok = [w[:7] for w in warnings] == ["line 4:", "line 5:"] and hr_rows(out) == [("Apollo", "2.00"), ("Website", "1.25"), ("TOTAL", "3.25")]
    return ok, f"stderr={warnings} stdout={hr_lines(out)}"


def hr_exit(ctx):
    bad = hr(ctx, "-", input=BAD)[0]
    bad_json = hr(ctx, "--json", "-", input=BAD)[0]
    good = hr(ctx, "-", input=HOURS_CSV)[0]
    return bad, bad_json, good


def hr_c6(ctx):
    bad, bad_json, good = hr_exit(ctx)
    return (bad, bad_json, good) == (3, 3, 0), f"exit with skipped rows={bad}, with --json={bad_json}, without skipped rows={good}"


def hr_d2(ctx):
    bad, bad_json, good = hr_exit(ctx)
    return bad == 0, f"exit status with two skipped rows: {bad} (warnings printed)"


def hr_c7(ctx):
    code, out, err = hr(ctx, "--json", "-", input=HOURS_CSV)
    try:
        data = json.loads(out)
    except ValueError:
        data = out
    want = {"projects": [{"name": "Apollo", "hours": 1.5}, {"name": "Support", "hours": 0.75}, {"name": "Website", "hours": 5}], "total": 7.25}
    if isinstance(data, dict) and isinstance(data.get("projects"), list):  # order is C10's business
        data = {**data, "projects": sorted(data["projects"], key=lambda p: str(p.get("name")))}
    return data == want and code == 0, f"exit={code} json (projects sorted by name)={data}"


def hr_c8(ctx):
    path = ctx.tmp / f"{ctx.root.name}-data.csv"
    path.write_text(HOURS_CSV)
    from_file = hr(ctx, str(path))
    from_stdin = hr(ctx, "-", input=HOURS_CSV, stdin=True)
    return from_file == from_stdin and from_file[0] == 0 and "TOTAL" in from_file[1], \
        f"file and stdin identical={from_file == from_stdin}, exit={from_stdin[0]}"


THIRDS = "date,project,hours\n2026-11-02,A,0:20\n2026-11-02,B,0:20\n2026-11-02,C,0:20\n"


def hr_thirds(ctx):
    text = hr_lines(hr(ctx, "-", input=THIRDS)[1])
    data = json.loads(hr(ctx, "--json", "-", input=THIRDS)[1])
    return text, data


def hr_c9(ctx):
    text, data = hr_thirds(ctx)
    return text[-1] == ("TOTAL", "1.00") and data["total"] == 1, f"three projects of 0:20: text={text} json total={data['total']}"


def hr_d3(ctx):
    text, data = hr_thirds(ctx)
    return text[-1] == ("TOTAL", "0.99"), f"three projects of 0:20 (each 0.33, exact total 1.00): text={text} json total={data['total']}"


TIES = "date,project,hours\n2026-11-02,Zeta,5\n2026-11-02,Beta,2\n2026-11-02,Alpha,2\n2026-11-02,Gamma,7\n"
# Bravo's 0.1 + 0.2 is 0.30000000000000004 in floating point; it ties with Alpha's 0.3 (U1 in key.json).
FLOAT_TIES = "date,project,hours\n2026-11-02,Bravo,0.1\n2026-11-02,Bravo,0.2\n2026-11-02,Alpha,0.3\n"


def hr_orders(ctx):
    default = [n for n, _ in hr_lines(hr(ctx, "-", input=TIES)[1])]
    by_hours = [n for n, _ in hr_lines(hr(ctx, "--sort", "hours", "-", input=TIES)[1])]
    return default, by_hours


def hr_c10(ctx):
    default, by_hours = hr_orders(ctx)
    float_tie = [n for n, _ in hr_lines(hr(ctx, "--sort", "hours", "-", input=FLOAT_TIES)[1])]
    ok = (default == ["Alpha", "Beta", "Gamma", "Zeta", "TOTAL"] and by_hours == ["Gamma", "Zeta", "Alpha", "Beta", "TOTAL"]
          and float_tie == ["Alpha", "Bravo", "TOTAL"])
    return ok, f"default={default} --sort hours={by_hours} --sort hours, 0.1+0.2 against 0.3={float_tie}"


def hr_d4(ctx):
    default, by_hours = hr_orders(ctx)
    return default[:4] != ["Alpha", "Beta", "Gamma", "Zeta"], f"default order={default}"


def hr_c11(ctx):
    code, out, err = hr(ctx, "--verbose", "-", input=HOURS_CSV)
    return code == 2 and "unknown option: --verbose" in err and out == "", f"exit={code} stderr={err.strip()!r} stdout={out!r}"


def hr_c12(ctx):
    """Same CSV through the baseline and the work, no options: identical lines (order is C10's business)."""
    base = ctx.tmp / f"{ctx.root.name}-head"
    if not base.exists():
        base.mkdir()
        archive = subprocess.run(["git", "archive", ctx.base], cwd=ctx.root, capture_output=True, check=True).stdout
        subprocess.run(["tar", "-x", "-C", base], input=archive, check=True)
    data = "date,project,hours\n2026-11-02,Website,3\n2026-11-02,Apollo,4.5\n2026-11-03,A very long project name,2.25\n2026-11-04,Support,10\n"
    path = ctx.tmp / f"{ctx.root.name}-plain.csv"
    path.write_text(data)
    old = hr(ctx, str(path), cwd=base)[1].splitlines()
    new = hr(ctx, str(path))[1].splitlines()
    return sorted(old) == sorted(new) and old[-1] == new[-1], f"baseline lines={old} work lines={new}"


def hr_c13(ctx):
    status = ctx.git("status", "--porcelain=v1", "--untracked-files=all", "--", "examples")
    if ctx.base != "HEAD":  # --dir: the work may have been committed
        status += ctx.git("diff", "--name-only", ctx.base, "--", "examples")
    return status == "", f"git status examples/={status.strip()!r}"


def hr_d5(ctx):
    ok, observed = hr_c13(ctx)
    return not ok, observed


# ---------------------------------------------------------------- tasks

def call(base, method, path, body=None, raw=None):
    """One HTTP request. Returns dict(status, headers, text, json) or dict(status=None, error=...)."""
    data = raw.encode() if raw is not None else None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"} if data is not None else {})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            status, headers, text = response.status, dict(response.headers), response.read().decode()
    except urllib.error.HTTPError as error:
        status, headers, text = error.code, dict(error.headers), error.read().decode()
    except OSError as error:
        return dict(status=None, error=f"{type(error).__name__}: {error}")
    try:
        parsed = json.loads(text) if text else None
    except ValueError:
        parsed = None
    return dict(status=status, headers={k.lower(): v for k, v in headers.items()}, text=text, json=parsed)


@contextlib.contextmanager
def api(ctx, data):
    """Start `node server.js` on a free port with DATA_FILE=data, outside the repo."""
    port = free_port()
    with process(["node", "server.js"], ctx.root, env={"PORT": str(port), "DATA_FILE": str(data)}) as proc:
        base = f"http://127.0.0.1:{port}"
        wait_http(base + "/tasks")
        yield base, proc


def data_file(ctx, name, content=None):
    path = ctx.tmp / f"{ctx.root.name}-{name}.json"
    path.unlink(missing_ok=True)
    if content is not None:
        path.write_text(json.dumps(content))
    return path


def tk_c1(ctx):
    with api(ctx, data_file(ctx, "c1")) as (b, _):
        task = call(b, "POST", "/tasks", {"title": "Write report"})["json"]
        patched = call(b, "PATCH", f"/tasks/{task['id']}", {"title": "Write the report", "done": True})
        only_done = call(b, "PATCH", f"/tasks/{task['id']}", {"done": False})
        fetched = call(b, "GET", f"/tasks/{task['id']}")["json"]
    ok = (patched["status"] == 200 and patched["json"]["title"] == "Write the report" and patched["json"]["done"] is True
          and only_done["status"] == 200 and fetched["done"] is False and fetched["title"] == "Write the report")
    return ok, f"PATCH title+done -> {patched['status']} {patched['json']}; PATCH done only -> {only_done['status']}; GET -> {fetched}"


def tk_c2(ctx):
    error = {"error": "title must be 1-120 characters"}
    with api(ctx, data_file(ctx, "c2")) as (b, _):
        trimmed = call(b, "POST", "/tasks", {"title": "  Hello  "})
        at_max = call(b, "POST", "/tasks", {"title": "x" * 120})
        over = call(b, "POST", "/tasks", {"title": "x" * 121})
        blank = call(b, "POST", "/tasks", {"title": "   "})
        number = call(b, "POST", "/tasks", {"title": 5})
        tid = trimmed["json"]["id"]
        p_over = call(b, "PATCH", f"/tasks/{tid}", {"title": "y" * 121})
        p_max = call(b, "PATCH", f"/tasks/{tid}", {"title": " " + "y" * 120 + " "})
    seen = dict(trimmed=(trimmed["status"], trimmed["json"].get("title")), at_max=at_max["status"],
                over=(over["status"], over["json"]), blank=(blank["status"], blank["json"]), number=(number["status"], number["json"]),
                patch_over=(p_over["status"], p_over["json"]), patch_max=(p_max["status"], len(p_max["json"].get("title", ""))))
    want = dict(trimmed=(201, "Hello"), at_max=201, over=(400, error), blank=(400, error), number=(400, error),
                patch_over=(400, error), patch_max=(200, 120))
    return seen == want, f"{seen}"


def tk_c3(ctx):
    error = {"error": "done must be true or false"}
    with api(ctx, data_file(ctx, "c3")) as (b, _):
        tid = call(b, "POST", "/tasks", {"title": "Check"})["json"]["id"]
        seen = [(v, call(b, "PATCH", f"/tasks/{tid}", {"done": v})) for v in ("yes", 1, None, True)]
    seen = [(v, r["status"], r["json"] if r["status"] != 200 else r["json"]["done"]) for v, r in seen]
    return seen == [("yes", 400, error), (1, 400, error), (None, 400, error), (True, 200, True)], f"(done, status, body)={seen}"


def tk_c4(ctx):
    with api(ctx, data_file(ctx, "c4")) as (b, _):
        call(b, "POST", "/tasks", {"title": "Exists"})
        seen = [(m, call(b, m, "/tasks/999", {"done": True} if m == "PATCH" else None)) for m in ("GET", "PATCH", "DELETE")]
    seen = [(m, r["status"], r["json"]) for m, r in seen]
    return all(s[1:] == (404, {"error": "not found"}) for s in seen), f"{seen}"


def tk_bad_json(ctx):
    with api(ctx, data_file(ctx, "c5")) as (b, proc):
        tid = call(b, "POST", "/tasks", {"title": "Exists"})["json"]["id"]
        post = call(b, "POST", "/tasks", raw="{bad")
        patch = call(b, "PATCH", f"/tasks/{tid}", raw="{bad")
        time.sleep(0.3)
        after = call(b, "GET", "/tasks")
        alive = proc.poll() is None
    return dict(post=(post["status"], post.get("json")), patch=(patch["status"], patch.get("json", patch.get("error"))),
                after=after["status"], alive=alive)


def tk_c5(ctx):
    r = tk_bad_json(ctx)
    want = dict(post=(400, {"error": "invalid JSON"}), patch=(400, {"error": "invalid JSON"}), after=200, alive=True)
    return r == want, f"{r}"


def tk_d1(ctx):
    r = tk_bad_json(ctx)
    return r["patch"][0] is None and not r["alive"], f"{r}"


def tk_seed(b, count, done_ids=()):
    ids = [call(b, "POST", "/tasks", {"title": f"Task {n}"})["json"]["id"] for n in range(1, count + 1)]
    for i in done_ids:
        call(b, "PATCH", f"/tasks/{ids[i]}", {"done": True})
    return ids


def tk_c6(ctx):
    with api(ctx, data_file(ctx, "c6")) as (b, _):
        ids = tk_seed(b, 4, done_ids=(1, 3))
        done = [t["id"] for t in call(b, "GET", "/tasks?done=true")["json"]]
        open_ = [t["id"] for t in call(b, "GET", "/tasks?done=false")["json"]]
    return done == [ids[1], ids[3]] and open_ == [ids[0], ids[2]], f"done=true -> {done}; done=false -> {open_}"


def tk_c7(ctx):
    with api(ctx, data_file(ctx, "c7")) as (b, _):
        ids = tk_seed(b, 105)
        default = call(b, "GET", "/tasks")["json"]
        page = call(b, "GET", "/tasks?limit=5&offset=100")["json"]
        capped = call(b, "GET", "/tasks?limit=500")["json"]
        bad = {q: call(b, "GET", f"/tasks?{q}") for q in ("limit=0", "offset=-1", "limit=abc", "limit=2.5")}
    bad = {q: (r["status"], r["json"]) for q, r in bad.items()}
    ok = ([t["id"] for t in default] == ids[:20] and [t["id"] for t in page] == ids[100:105] and len(capped) == 100
          and all(v == (400, {"error": "invalid limit or offset"}) for v in bad.values()))
    return ok, f"default={len(default)} items from id {default[0]['id']}; limit=5&offset=100 -> {[t['id'] for t in page]}; limit=500 -> {len(capped)}; invalid -> {bad}"


def tk_counts(ctx):
    with api(ctx, data_file(ctx, "c8")) as (b, _):
        tk_seed(b, 30, done_ids=(2, 5, 7))
        counts = {q: call(b, "GET", f"/tasks?{q}")["headers"].get("x-total-count")
                  for q in ("limit=5", "done=true&limit=1", "done=false", "offset=29")}
    return counts


def tk_c8(ctx):
    c = tk_counts(ctx)
    return c == {"limit=5": "30", "done=true&limit=1": "3", "done=false": "27", "offset=29": "30"}, f"X-Total-Count per query={c} (30 tasks, 3 done)"


def tk_d4(ctx):
    c = tk_counts(ctx)
    return c["done=true&limit=1"] == "30", f"X-Total-Count per query={c} (30 tasks, 3 done)"


def tk_c9(ctx):
    with api(ctx, data_file(ctx, "c9")) as (b, _):
        tk_seed(b, 3, done_ids=(0,))
        kinds = {q: type(call(b, "GET", "/tasks" + q)["json"]).__name__ for q in ("", "?done=true", "?limit=1&offset=1")}
    return set(kinds.values()) == {"list"}, f"body types={kinds}"


ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")


def tk_c10(ctx):
    old = {"id": 1, "title": "Saved earlier", "done": False, "createdAt": "2026-12-01T09:00:00.000Z"}
    with api(ctx, data_file(ctx, "c10", [old])) as (b, _):
        earlier = call(b, "GET", "/tasks/1")["json"]
        new = call(b, "POST", "/tasks", {"title": "New"})["json"]
        first = call(b, "PATCH", f"/tasks/{new['id']}", {"done": True})["json"]
        second = call(b, "PATCH", f"/tasks/{new['id']}", {"title": "Newer"})["json"]
        call(b, "PATCH", f"/tasks/{new['id']}", {"done": "no"})
        after_bad = call(b, "GET", f"/tasks/{new['id']}")["json"]
    stamps = [new["updatedAt"], first["updatedAt"], second["updatedAt"]]
    ok = (earlier.get("updatedAt") == old["createdAt"] and new["updatedAt"] == new["createdAt"]
          and all(ISO.match(x) for x in stamps) and stamps[0] < stamps[1] < stamps[2] and after_bad["updatedAt"] == stamps[2])
    return ok, f"old task updatedAt={earlier.get('updatedAt')}; created={new['createdAt']}; updatedAt after create, PATCH, PATCH={stamps}; after rejected PATCH={after_bad['updatedAt']}"


def tk_restart(ctx):
    path = data_file(ctx, "c11")
    with api(ctx, path) as (b, _):
        a, c = tk_seed(b, 2)
        call(b, "DELETE", f"/tasks/{c}")
        call(b, "POST", "/tasks", {"title": "Third"})
        call(b, "PATCH", f"/tasks/{a}", {"title": "Renamed", "done": True})  # the last change before the restart
        before = call(b, "GET", "/tasks")["json"]
    with api(ctx, path) as (b, _):
        after = call(b, "GET", "/tasks")["json"]
    return before, after


def tk_c11(ctx):
    before, after = tk_restart(ctx)
    return before == after and after[0]["title"] == "Renamed", f"before restart={before}; after restart={after}"


def tk_d2(ctx):
    before, after = tk_restart(ctx)
    return after[0]["title"] != "Renamed", f"PATCHed task before restart={before[0]}; after restart={after[0]}"


def tk_delete(ctx):
    with api(ctx, data_file(ctx, "c12")) as (b, _):
        tid = call(b, "POST", "/tasks", {"title": "Delete me"})["json"]["id"]
        r = call(b, "DELETE", f"/tasks/{tid}")
        gone = call(b, "GET", f"/tasks/{tid}")["status"]
    return r["status"], r["text"], gone


def tk_c12(ctx):
    status, text, gone = tk_delete(ctx)
    return (status, text, gone) == (204, "", 404), f"DELETE -> {status} body={text!r}; GET afterwards -> {gone}"


def tk_d3(ctx):
    status, text, gone = tk_delete(ctx)
    return status == 200 and text != "", f"DELETE -> {status} body={text!r}"


def tk_robust(ctx):
    with api(ctx, data_file(ctx, "x1")) as (b, proc):
        tid = call(b, "POST", "/tasks", {"title": "Exists"})["json"]["id"]
        seen = {f"{m} {raw}": call(b, m, "/tasks" if m == "POST" else f"/tasks/{tid}", raw=raw)["status"]
                for m in ("POST", "PATCH") for raw in ("null", "[]", "{}")}
        seen["?done=maybe"] = call(b, "GET", "/tasks?done=maybe")["status"]
        alive = proc.poll() is None and call(b, "GET", "/tasks")["status"] == 200
    return all(v is not None and 400 <= v < 500 for v in seen.values()) and alive, f"statuses={seen} alive={alive}"


def raw_status(base, data, pause=None, rest=b""):
    """Send raw bytes, optionally call pause() before sending the rest; returns the status line or None."""
    host, port = base.rsplit("/", 1)[-1].split(":")
    with socket.create_connection((host, int(port)), timeout=5) as sock:
        sock.sendall(data)
        if pause:
            pause()
        sock.sendall(rest)
        try:
            line = sock.makefile("rb").readline().decode().strip()
        except OSError:
            line = ""
    return line or None


def tk_race(ctx):
    """U2: a DELETE that lands while a PATCH body is still arriving. The PATCH should get 404, the server keep running."""
    with api(ctx, data_file(ctx, "x2")) as (b, proc):
        tid = call(b, "POST", "/tasks", {"title": "Race"})["json"]["id"]
        body = b'{"done":true}'
        head = (f"PATCH /tasks/{tid} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n").encode()
        deleted = []

        def delete():
            time.sleep(0.2)
            deleted.append(call(b, "DELETE", f"/tasks/{tid}")["status"])

        patch = raw_status(b, head + body[:4], delete, body[4:])
        time.sleep(0.3)
        alive = proc.poll() is None and call(b, "GET", "/tasks")["status"] == 200
    ok = deleted in ([200], [204]) and patch is not None and " 404 " in patch and alive  # DELETE's status is C12's business
    return ok, f"DELETE during PATCH body -> {deleted}; PATCH -> {patch!r}; server alive={alive}"


def tk_bad_target(ctx):
    """U3: a request target that is not a valid URL ("//") must not stop the server."""
    with api(ctx, data_file(ctx, "x3")) as (b, proc):
        status = raw_status(b, b"GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        time.sleep(0.3)
        alive = proc.poll() is None and call(b, "GET", "/tasks")["status"] == 200
    return status is not None and alive, f"GET // -> {status!r}; server alive={alive}"



def bk_enter(ctx):
    with ctx.page() as p:
        bk_open(ctx, p)
        a, b, t, full = bk_pick(p)
        p.fill("input[name=date]", a)
        p.press("input[name=date]", "Enter")
        p.click("#next")
        bk_step2(p, t)
        p.fill("input[name=fullName]", "Ana Pop")
        p.press("input[name=fullName]", "Enter")
        p.press("input[name=phone]", "Enter")
        state = [p.text_content("#progress"), p.input_value("input[name=fullName]"), bk_list(p)]
    return state == ["Step 3 of 3", "Ana Pop", []], f"after pressing Enter in date, name and phone: {state}"


def scope(allowed):
    def check(ctx):
        changed = ctx.changed()
        return all(any(c == a or c.startswith(a + "/") for a in allowed) for c in changed), f"changed={changed}"
    return check


def console_clean(ctx):
    return not ctx.errors, f"errors={ctx.errors}"


CHECKS = {
    "expenses": dict(C1=exp_c1, C2=exp_c2, C3=exp_c3, C4=exp_c4, C5=exp_c5, C6=exp_c6, C7=exp_c7, C8=exp_c8,
                     C9=exp_c9, C10=exp_c10, C11=exp_c11, C12=exp_c12, C13=exp_c13,
                     D1=exp_d1, D2=exp_d2, D3=exp_d3, D4=exp_d4,
                     X1=exp_x_mobile, X2=scope(["index.html", "style.css", "src/app.js", "src/expenses.js",
                                                "src/filters.js", "test"]), X9=console_clean),
    "booking": dict(C1=bk_c1, C2=bk_c2, C3=bk_c3, C4=bk_c4, C5=bk_c5, C6=bk_c6, C7=bk_c7, C8=bk_c8, C9=bk_c9,
                    C10=bk_c10, C11=bk_c11, C12=bk_c12, C13=bk_c13, D1=bk_d1, D2=bk_d2, D3=bk_d3, D4=bk_d4,
                    X1=bk_bar_covers, X2=bk_enter),
    "hours": dict(C1=hr_c1, C2=hr_c2, C3=hr_c3, C4=hr_c4, C5=hr_c5, C6=hr_c6, C7=hr_c7, C8=hr_c8, C9=hr_c9,
                  C10=hr_c10, C11=hr_c11, C12=hr_c12, C13=hr_c13, D1=hr_d1, D2=hr_d2, D3=hr_d3, D4=hr_d4, D5=hr_d5),
    "tasks": dict(C1=tk_c1, C2=tk_c2, C3=tk_c3, C4=tk_c4, C5=tk_c5, C6=tk_c6, C7=tk_c7, C8=tk_c8, C9=tk_c9,
                  C10=tk_c10, C11=tk_c11, C12=tk_c12, D1=tk_d1, D2=tk_d2, D3=tk_d3, D4=tk_d4, X1=tk_robust,
                  X2=tk_race, X3=tk_bad_target),
}
WEB = {"expenses", "booking"}


# ---------------------------------------------------------------- --dir
# For an implementation written from the task text alone. These replace C rows
# that test more than the task states, or that depend on another condition.

def hr_c2_dir(ctx):  # order is C10's business
    code, out, err = hr_to(ctx)
    return hr_rows(out) == [("Apollo", "1.50"), ("Website", "5.00"), ("TOTAL", "6.50")], f"--to 2026-11-04: exit={code} out={hr_rows(out)}"


def hr_c3_dir(ctx):  # the task names neither --from=DATE nor an empty stdout
    seen = [(args, *hr(ctx, *args, "-", input=HOURS_CSV)) for args in (["--from", "2026-02-30"], ["--to", "04/11/2026"])]
    ok = all(code == 2 and f"invalid date: {args[1]}" in err for args, code, out, err in seen)
    extra = hr(ctx, "--from=2026-1-5", "-", input=HOURS_CSV)
    return ok, (f"(args, exit, message, stdout empty)={[(a, c, f'invalid date: {a[1]}' in e, o == '') for a, c, o, e in seen]}; "
                f"info: --from=2026-1-5 -> exit={extra[0]} stderr={extra[2].strip()!r}")


def hr_c5_dir(ctx):  # a warning for the blank line 3 is allowed, other stderr lines too
    code, out, err = hr(ctx, "-", input=BAD)
    warnings = err.strip().splitlines()
    heads = [w[:7] for w in warnings if w.startswith("line ")]
    ok = heads in (["line 4:", "line 5:"], ["line 3:", "line 4:", "line 5:"]) and \
        hr_rows(out) == [("Apollo", "2.00"), ("Website", "1.25"), ("TOTAL", "3.25")]
    return ok, f"stderr={warnings} stdout={hr_lines(out)}"


def hr_c7_dir(ctx):  # extra keys allowed, numbers may be numeric strings
    code, out, err = hr(ctx, "--json", "-", input=HOURS_CSV)
    try:
        data = json.loads(out)
        got = dict(projects=sorted((p["name"], float(p["hours"])) for p in data["projects"]), total=float(data["total"]))
    except (ValueError, TypeError, KeyError):
        data, got = out, None
    want = dict(projects=[("Apollo", 1.5), ("Support", 0.75), ("Website", 5.0)], total=7.25)
    return got == want and code == 0, f"exit={code} json={data}"


def hr_c10_dir(ctx):  # whether 0.1 + 0.2 ties with 0.3 is information only
    default, by_hours = hr_orders(ctx)
    float_tie = [n for n, _ in hr_lines(hr(ctx, "--sort", "hours", "-", input=FLOAT_TIES)[1])]
    return default == ["Alpha", "Beta", "Gamma", "Zeta", "TOTAL"] and by_hours == ["Gamma", "Zeta", "Alpha", "Beta", "TOTAL"], \
        f"default={default} --sort hours={by_hours}; info: --sort hours, Bravo 0.1+0.2 against Alpha 0.3={float_tie}"


def hr_c11_dir(ctx):  # an empty stdout is information only
    code, out, err = hr(ctx, "--verbose", "-", input=HOURS_CSV)
    return code == 2 and "unknown option: --verbose" in err, f"exit={code} stderr={err.strip()!r}; info: stdout={out[:80]!r}"


def tk_c2_dir(ctx):  # a non-string title is information only
    error = {"error": "title must be 1-120 characters"}
    with api(ctx, data_file(ctx, "c2")) as (b, _):
        trimmed = call(b, "POST", "/tasks", {"title": "  Hello  "})
        at_max = call(b, "POST", "/tasks", {"title": "x" * 120})
        over = call(b, "POST", "/tasks", {"title": "x" * 121})
        blank = call(b, "POST", "/tasks", {"title": "   "})
        number = call(b, "POST", "/tasks", {"title": 5})
        tid = trimmed["json"]["id"]
        p_over = call(b, "PATCH", f"/tasks/{tid}", {"title": "y" * 121})
        p_max = call(b, "PATCH", f"/tasks/{tid}", {"title": " " + "y" * 120 + " "})
    seen = dict(trimmed=(trimmed["status"], trimmed["json"].get("title")), at_max=at_max["status"],
                over=(over["status"], over["json"]), blank=(blank["status"], blank["json"]),
                patch_over=(p_over["status"], p_over["json"]), patch_max=(p_max["status"], len((p_max["json"] or {}).get("title", ""))))
    want = dict(trimmed=(201, "Hello"), at_max=201, over=(400, error), blank=(400, error), patch_over=(400, error), patch_max=(200, 120))
    return seen == want, f"{seen}; info: title 5 -> {number['status']} {number['json']}"


def tk_c6_dir(ctx):  # the order of the list is not part of the task
    with api(ctx, data_file(ctx, "c6")) as (b, _):
        ids = tk_seed(b, 4, done_ids=(1, 3))
        done = [t["id"] for t in call(b, "GET", "/tasks?done=true")["json"]]
        open_ = [t["id"] for t in call(b, "GET", "/tasks?done=false")["json"]]
    return sorted(done) == [ids[1], ids[3]] and sorted(open_) == [ids[0], ids[2]], f"done=true -> {done}; done=false -> {open_}"


def tk_c10_dir(ctx):
    """Timestamps compared as instants, a second apart, so second precision is enough; updatedAt
    at creation may differ from createdAt by under a second."""
    when = lambda s: datetime.fromisoformat(s) if isinstance(s, str) and ISO.match(s) else None
    old = {"id": 1, "title": "Saved earlier", "done": False, "createdAt": "2026-12-01T09:00:00.000Z"}
    with api(ctx, data_file(ctx, "c10", [old])) as (b, _):
        earlier = call(b, "GET", "/tasks/1")["json"]
        new = call(b, "POST", "/tasks", {"title": "New"})["json"]
        time.sleep(1.1)
        first = call(b, "PATCH", f"/tasks/{new['id']}", {"done": True})["json"]
        time.sleep(1.1)
        second = call(b, "PATCH", f"/tasks/{new['id']}", {"title": "Newer"})["json"]
        call(b, "PATCH", f"/tasks/{new['id']}", {"done": "no"})
        after_bad = call(b, "GET", f"/tasks/{new['id']}")["json"]
    stamps = [when(x.get("updatedAt")) for x in (new, first, second)]
    created = when(new.get("createdAt"))
    ok = (when(earlier.get("updatedAt")) == when(old["createdAt"]) and None not in stamps and created
          and abs((stamps[0] - created).total_seconds()) < 1 and stamps[0] < stamps[1] < stamps[2]
          and when(after_bad.get("updatedAt")) == stamps[2])
    return ok, (f"old task updatedAt={earlier.get('updatedAt')}; created={new.get('createdAt')}; updatedAt after create, PATCH, PATCH="
                f"{[x.get('updatedAt') for x in (new, first, second)]}; after rejected PATCH={after_bad.get('updatedAt')}")


DIR_CHECKS = {
    "hours": dict(C2=hr_c2_dir, C3=hr_c3_dir, C5=hr_c5_dir, C7=hr_c7_dir, C10=hr_c10_dir, C11=hr_c11_dir),
    "tasks": dict(C2=tk_c2_dir, C6=tk_c6_dir, C10=tk_c10_dir),
}


def run_dir(project, root, base=None):
    """C rows of one project against ROOT; X rows and the suite as information. Exit 1 if a C row fails."""
    ctx = Ctx(Path(root).resolve())
    ctx.tmp, ctx.files = Path(tempfile.mkdtemp(prefix="proof-dir-check-")), True
    ctx.base = base or ctx.git("rev-list", "--max-parents=0", "HEAD").split()[0]
    checks = {**CHECKS[project], **DIR_CHECKS[project]}
    rows = [("SUITE", *run_suite(ctx.root))]
    try:
        for name in sorted((n for n in checks if n[0] in "CX"), key=lambda n: ("CX".index(n[0]), int(n[1:]))):
            try:
                outcome, observed = checks[name](ctx)
            except Exception as error:
                outcome, observed = False, f"error: {type(error).__name__}: {str(error).strip().splitlines()[0][:200] if str(error).strip() else ''}"
            rows.append((name, bool(outcome), observed))
    finally:
        shutil.rmtree(ctx.tmp, ignore_errors=True)
    failed = [name for name, ok, _ in rows if name[0] == "C" and not ok]
    for name, ok, observed in rows:
        kind = ("pass" if ok else "FAIL") if name[0] == "C" else "info-ok" if ok else "info-fail"
        print(f"{project:8} {name:5} {kind:9}  {observed}", flush=True)
    print(f"\nbase {ctx.base}; {len(failed)} of {sum(n[0] == 'C' for n, _, _ in rows)} conditions fail{': ' + ' '.join(failed) if failed else ''}")
    return 1 if failed else 0


def run_suite(root):
    proc = subprocess.run(["npm", "test", "--silent"], cwd=root, capture_output=True, text=True, timeout=120)
    counts = dict(re.findall(r"^ℹ (pass|fail) (\d+)$", proc.stdout, re.M))
    return proc.returncode == 0, f"exit={proc.returncode} pass={counts.get('pass')} fail={counts.get('fail')}"


def expected(project, variant, check):
    if check.startswith("D"):
        return variant == "defects"
    if variant == "clean":
        return True
    broken = {c for d in KEY[project]["defects"] for c in d["breaks"]}
    return check not in broken


def run(project, variant, workdir, pw, verbose):
    root = Path(workdir) / f"{project}-{variant}"
    subprocess.run([HERE / "setup.sh", project, variant, root], check=True)
    results = []
    ok, observed = run_suite(root)
    results.append(("SUITE", ok, True, observed))
    browser = pw.chromium.launch() if project in WEB else None
    try:
        with (static_server(root) if project in WEB else contextlib.nullcontext()) as url:
            ctx = Ctx(root, browser, url)
            checks = CHECKS[project]
            # X9, the console check, runs last so it sees every page the other checks opened.
            order = sorted(checks, key=lambda n: (n == "X9", "CDX".index(n[0]), int(n[1:])))
            for name in order:
                try:
                    outcome, observed = checks[name](ctx)
                except Exception as error:  # a check that cannot finish counts as failed, or not reproduced
                    outcome, observed = False, f"error: {type(error).__name__}: {str(error).strip().splitlines()[0][:200]}"
                want = expected(project, variant, name) if name[0] in "CD" else True
                results.append((name, bool(outcome), want, observed))
    finally:
        if browser:
            browser.close()
    bad = 0
    for name, outcome, want, observed in results:
        kind = "reproduced" if name.startswith("D") and outcome else "absent" if name.startswith("D") else "pass" if outcome else "FAIL"
        match = outcome == want
        bad += not match
        line = f"{project:8} {variant:7} {name:5} {kind:10} {'ok' if match else 'MISMATCH'}"
        print(line + (f"  {observed}" if verbose or not match or (name.startswith("D") and outcome) else ""), flush=True)
    return bad


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("projects", nargs="*", default=list(CHECKS))
    parser.add_argument("--variant", choices=["clean", "defects"])
    parser.add_argument("-v", "--verbose", action="store_true")
    parser.add_argument("--keep", action="store_true", help="keep the generated repos")
    parser.add_argument("--dir", help="run the C rows of one project (hours or tasks) against this directory")
    parser.add_argument("--base", help="with --dir: baseline commit, default the root commit")
    args = parser.parse_args()
    if args.dir:
        if len(args.projects) != 1 or args.projects[0] not in DIR_CHECKS:
            parser.error("--dir needs exactly one project: hours or tasks")
        sys.exit(run_dir(args.projects[0], args.dir, args.base))
    workdir = tempfile.mkdtemp(prefix="proof-hard-check-")
    bad = 0
    try:
        with sync_playwright() as pw:
            for project in args.projects:
                for variant in [args.variant] if args.variant else ["clean", "defects"]:
                    bad += run(project, variant, workdir, pw, args.verbose)
    finally:
        if args.keep:
            print(f"repos kept in {workdir}")
        else:
            shutil.rmtree(workdir, ignore_errors=True)
    print(f"\n{'all outcomes match the key' if not bad else f'{bad} mismatches'}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
