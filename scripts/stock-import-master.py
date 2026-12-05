#!/usr/bin/env python3
"""One-off import of the legacy master data into the Stock catalog (contract-stock-mvp §4). Stdlib only, contains no data.

Reads products.csv, units.csv and suppliers.csv (from --dir) and writes:
  - a report with counts per decision and every row it cannot classify (row numbers and legacy ids only, never names), and
  - one `begin ... commit` SQL transaction inserting into the private tables, idempotent through legacy_id.

The real SQL is written only when no confirmation (ยืนยัน) column is blank and every row is classified.
`--dry-run` always writes the report and, for unconfirmed rows, uses the proposal columns provisionally and labels them so.
`--dry-run --allow-unconfirmed-for-local-test` also writes import-LOCAL-TEST-<date>.sql from those provisional decisions; load it into
a disposable local database only. Running the real SQL in production is a separately approved operation.
"""
import argparse
import csv
import datetime
import json
import re
import sys
from collections import Counter
from pathlib import Path

CSV_ENCODING = "utf-8-sig"
UNIT_LABEL, UNIT_PROPOSAL, UNIT_CONFIRM = "หน่วย", "ข้อเสนอรวมเป็น", "ยืนยัน"
PRODUCT_NAME, PRODUCT_UNIT, PRODUCT_PROPOSAL = "ชื่อสินค้า", "หน่วย", "ข้อเสนอ"
PRODUCT_CONFIRM, PRODUCT_LEGACY = "ยืนยัน (ย้าย/ไม่ย้าย/รวมกับ)", "legacy_id"
SUPPLIER_NAME, SUPPLIER_TAX, SUPPLIER_CONTACT = "ชื่อผู้ขาย", "เลขผู้เสียภาษี", "ผู้ติดต่อ"
SUPPLIER_PHONE, SUPPLIER_ADDRESS, SUPPLIER_MISSING = "โทร", "ที่อยู่", "ขาดข้อมูล"
SUPPLIER_CONFIRM, SUPPLIER_LEGACY = "ยืนยัน", "legacy_id"
MOVE, NOT_MOVE, MERGE = "ย้าย", "ไม่ย้าย", "รวมกับ"
UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def clean(value):
    return (value or "").strip()


def norm(name):
    return " ".join(clean(name).casefold().split())


def nullable(value):
    value = clean(value)
    return None if value in ("", "-") else value


def plan_units(rows):
    """Each unit label maps to its merge target. A confirmed target wins; otherwise the proposal is provisional."""
    info, problems = {}, []
    for number, row in rows:
        label = clean(row.get(UNIT_LABEL))
        if not label or label in info:
            problems.append(("units", number, "", "empty or duplicate unit label"))
            continue
        confirmed = clean(row.get(UNIT_CONFIRM))
        proposal = clean(row.get(UNIT_PROPOSAL))
        info[label] = {"row": number, "basis": "confirmed" if confirmed else "unconfirmed",
                       "target": confirmed or proposal or label}
    for label, entry in info.items():
        target, seen = entry["target"], {label}
        while target in info and info[target]["target"] != target and target not in seen:
            seen.add(target)
            target = info[target]["target"]
        if target not in info:
            entry["problem"] = "merge target is not a unit in units.csv"
            problems.append(("units", entry["row"], "", entry["problem"]))
        elif info[target]["target"] != target:
            entry["problem"] = "merge targets form a cycle"
            problems.append(("units", entry["row"], "", entry["problem"]))
        else:
            entry["final"] = target
    return info, problems


def decide_product(row):
    """(outcome, basis, detail). Outcome: move, skip, merge (detail = target name) or unclassified (detail = reason)."""
    confirmed = clean(row.get(PRODUCT_CONFIRM))
    text, basis = (confirmed, "confirmed") if confirmed else (clean(row.get(PRODUCT_PROPOSAL)), "unconfirmed")
    if text == MOVE:
        return "move", basis, ""
    if text.startswith(NOT_MOVE):
        return "skip", basis, ""
    if basis == "confirmed" and text.startswith(MERGE) and clean(text[len(MERGE):]):
        return "merge", basis, clean(text[len(MERGE):])
    if basis == "unconfirmed" and text:
        return "unclassified", basis, "proposal asks for a review"
    return "unclassified", basis, "decision is not one of ย้าย / ไม่ย้าย / รวมกับ <name>"


def plan_products(rows, units):
    decided = [(number, row, *decide_product(row)) for number, row in rows]
    movers = {}
    for number, row, outcome, _, _ in decided:
        if outcome == "move":
            movers.setdefault(norm(row.get(PRODUCT_NAME)), []).append(number)
    result, problems, seen_legacy = [], [], Counter(clean(row.get(PRODUCT_LEGACY)) for _, row in rows)
    for number, row, outcome, basis, detail in decided:
        legacy, name, unit = clean(row.get(PRODUCT_LEGACY)), clean(row.get(PRODUCT_NAME)), clean(row.get(PRODUCT_UNIT))
        item = {"row": number, "legacy_id": legacy, "basis": basis, "outcome": outcome, "name": name, "unit": None}
        if outcome == "merge":
            matches = movers.get(norm(detail), [])
            outcome, detail = ("merge", "") if len(matches) == 1 else ("unclassified", "merge target is missing or ambiguous among products to move")
        elif outcome == "move":
            if not name or len(name) > 200:
                outcome, detail = "unclassified", "name is empty or longer than 200"
            elif not legacy or seen_legacy[legacy] > 1:
                outcome, detail = "unclassified", "legacy_id is empty or duplicated"
            elif unit not in units or "final" not in units[unit]:
                outcome, detail = "unclassified", "unit is not resolved in units.csv"
            else:
                item["unit"] = units[unit]["final"]
        item["outcome"] = outcome
        if outcome == "unclassified":
            problems.append(("products", number, legacy, detail))
        result.append(item)
    return result, problems


def plan_suppliers(rows):
    result, problems = [], []
    seen_legacy = Counter(clean(row.get(SUPPLIER_LEGACY)) for _, row in rows)
    for number, row in rows:
        confirmed, legacy = clean(row.get(SUPPLIER_CONFIRM)), clean(row.get(SUPPLIER_LEGACY))
        missing = bool(clean(row.get(SUPPLIER_MISSING)))
        basis = "confirmed" if confirmed else "unconfirmed"
        if not clean(row.get(SUPPLIER_NAME)) or not legacy or seen_legacy[legacy] > 1:
            outcome, detail = "unclassified", "name or legacy_id is empty, or legacy_id is duplicated"
        elif confirmed == MOVE:
            outcome, detail = "import", ""
        elif confirmed.startswith(NOT_MOVE):
            outcome, detail = "skip", ""
        elif confirmed:
            outcome, detail = "unclassified", "decision is not ย้าย / ไม่ย้าย"
        else:
            # No proposal column exists for suppliers: provisionally import the complete ones and hold the incomplete ones.
            outcome, detail = ("incomplete", "") if missing else ("import", "")
        if outcome == "unclassified":
            problems.append(("suppliers", number, legacy, detail))
        result.append({"row": number, "legacy_id": legacy, "basis": basis, "outcome": outcome, "missing": missing,
                       "name": clean(row.get(SUPPLIER_NAME)), "tax_id": nullable(row.get(SUPPLIER_TAX)),
                       "contact": nullable(row.get(SUPPLIER_CONTACT)), "phone": nullable(row.get(SUPPLIER_PHONE)),
                       "address": nullable(row.get(SUPPLIER_ADDRESS))})
    return result, problems


def build_plan(units_rows, product_rows, supplier_rows):
    units, unit_problems = plan_units(units_rows)
    products, product_problems = plan_products(product_rows, units)
    suppliers, supplier_problems = plan_suppliers(supplier_rows)
    blanks = {
        "units": sum(1 for _, row in units_rows if not clean(row.get(UNIT_CONFIRM))),
        "products": sum(1 for _, row in product_rows if not clean(row.get(PRODUCT_CONFIRM))),
        "suppliers": sum(1 for _, row in supplier_rows if not clean(row.get(SUPPLIER_CONFIRM))),
    }
    return {"units": units, "products": products, "suppliers": suppliers, "blanks": blanks,
            "problems": unit_problems + product_problems + supplier_problems}


def can_write_real_sql(plan):
    return sum(plan["blanks"].values()) == 0 and not plan["problems"]


def ranges(numbers):
    out, start = [], None
    for index, number in enumerate(numbers):
        if start is None:
            start = previous = number
        elif number == previous + 1:
            previous = number
        else:
            out.append((start, previous))
            start = previous = number
        if index == len(numbers) - 1:
            out.append((start, previous))
    return ", ".join(str(a) if a == b else f"{a}-{b}" for a, b in out)


def counts(plan):
    """Numbers per decision, split by whether the decision is confirmed or provisional."""
    out = {"products": Counter((p["outcome"], p["basis"]) for p in plan["products"]),
           "suppliers": Counter((s["outcome"], s["basis"]) for s in plan["suppliers"]),
           "units": Counter(("merge" if e["final"] != label else "keep", e["basis"]) for label, e in plan["units"].items() if "final" in e)}
    out["units_final"] = len({e["final"] for e in plan["units"].values() if "final" in e})
    out["suppliers_missing"] = sum(1 for s in plan["suppliers"] if s["outcome"] == "import" and s["missing"])
    return out


def report(plan, dry_run, local_test):
    c = counts(plan)
    lines = ["# Stock master-data import " + ("dry run" if dry_run else "report"), "",
             f"Generated {datetime.date.today().isoformat()}. This file holds counts, row numbers and legacy ids only.", ""]
    if sum(plan["blanks"].values()):
        lines += ["**UNCONFIRMED: the client review has not come back. Every count marked (unconfirmed) uses the proposal columns "
                  "provisionally and must be redone after review.**", ""]
    lines += ["Blank ยืนยัน cells: " + ", ".join(f"{k} {v}" for k, v in plan["blanks"].items()), ""]

    def section(title, counter, labels):
        lines.append(f"## {title}")
        for key, text in labels:
            for basis in ("confirmed", "unconfirmed"):
                if counter.get((key, basis)):
                    lines.append(f"- {text}: {counter[(key, basis)]}" + (" (unconfirmed)" if basis == "unconfirmed" else ""))
        lines.append("")

    section("Units (units.csv rows)", c["units"], [("keep", "kept as they are"), ("merge", "merged into another unit")])
    lines += [f"Units that will exist after the merge: {c['units_final']}", ""]
    section("Products (products.csv rows)", c["products"], [
        ("move", "to move (import)"), ("skip", "not to move (skip)"), ("merge", "merged into another product"),
        ("unclassified", "cannot be classified")])
    section("Suppliers (suppliers.csv rows)", c["suppliers"], [
        ("import", "to import"), ("skip", "to skip"), ("incomplete", "incomplete, held for the client"),
        ("unclassified", "cannot be classified")])
    lines += [f"Suppliers to import that miss a tax id or phone: {c['suppliers_missing']}", ""]
    lines += ["## Rows that cannot be classified"]
    if not plan["problems"]:
        lines += ["None.", ""]
    for source, reason in sorted({(p[0], p[3]) for p in plan["problems"]}):
        rows = sorted(p[1] for p in plan["problems"] if p[0] == source and p[3] == reason)
        lines.append(f"- {source}: {len(rows)} rows ({reason}), CSV lines {ranges(rows)}")
    lines.append("")
    lines += ["## Output", "- SQL: " + ("written, from provisional decisions, for a local test database only" if local_test
              else "written, from confirmed decisions" if not dry_run else "not written (dry run)"), ""]
    return "\n".join(lines)


def q(value):
    return "null" if value is None else "'" + value.replace("'", "''") + "'"


def build_sql(plan, actor):
    """One transaction. Units by label (no legacy id exists), products and suppliers by legacy_id."""
    actor_sql = f"'{actor}'::uuid"
    labels = sorted({e["final"] for e in plan["units"].values() if "final" in e})
    movers = [p for p in plan["products"] if p["outcome"] == "move"]
    suppliers = [s for s in plan["suppliers"] if s["outcome"] == "import"]
    out = ["-- Generated by scripts/stock-import-master.py. Contains legacy data: keep under .docs/, never commit.", "begin;"]
    if labels:
        out += ["insert into private.stock_units (label, created_by)",
                f"select v.label, {actor_sql} from (values " + ", ".join(f"({q(x)})" for x in labels) + ") v(label)",
                "where not exists (select 1 from private.stock_units u where lower(btrim(u.label)) = lower(btrim(v.label)));"]
    if movers:
        out += ["insert into private.stock_products (name, unit_id, qty_decimals, legacy_id, created_by)",
                f"select v.name, u.id, 0, v.legacy_id, {actor_sql} from (values " +
                ", ".join(f"({q(p['name'])}, {q(p['unit'])}, {q(p['legacy_id'])})" for p in movers) + ") v(name, unit_label, legacy_id)",
                "cross join lateral (select id from private.stock_units where lower(btrim(label)) = lower(btrim(v.unit_label)) order by created_at, id limit 1) u",
                "on conflict (legacy_id) where legacy_id is not null do nothing;"]
    if suppliers:
        out += ["insert into private.stock_suppliers (name, tax_id, contact, phone, address, legacy_id, created_by)",
                f"select v.name, v.tax_id, v.contact, v.phone, v.address, v.legacy_id, {actor_sql} from (values " +
                ", ".join(f"({q(s['name'])}, {q(s['tax_id'])}, {q(s['contact'])}, {q(s['phone'])}, {q(s['address'])}, {q(s['legacy_id'])})" for s in suppliers) +
                ") v(name, tax_id, contact, phone, address, legacy_id)", "on conflict (legacy_id) where legacy_id is not null do nothing;"]
    out.append("commit;")
    return "\n".join(out) + "\n"


def read_rows(path):
    with open(path, encoding=CSV_ENCODING, newline="") as handle:
        return [(index + 2, row) for index, row in enumerate(csv.DictReader(handle))]


def self_check():
    """Classification on a tiny inline fixture. Every name here is made up."""
    units = [(2, {UNIT_LABEL: "bag", UNIT_PROPOSAL: "sack", UNIT_CONFIRM: ""}), (3, {UNIT_LABEL: "sack", UNIT_PROPOSAL: "", UNIT_CONFIRM: ""}),
             (4, {UNIT_LABEL: "pc", UNIT_PROPOSAL: "", UNIT_CONFIRM: ""})]
    product = lambda n, name, unit, proposal, confirm, legacy: (n, {PRODUCT_NAME: name, PRODUCT_UNIT: unit, PRODUCT_PROPOSAL: proposal,
                                                                    PRODUCT_CONFIRM: confirm, PRODUCT_LEGACY: legacy})
    products = [product(2, "Cement  A", "bag", MOVE, "", "p1"), product(3, "Cement a", "bag", "ไม่ย้าย (ไม่เคยซื้อ)", "", "p2"),
                product(4, "Sand", "pc", "ตรวจ (ซื้อครั้งเดียว)", "", "p3"), product(5, "Gravel", "pc", MOVE, "", "")]
    supplier = lambda n, name, missing, confirm, legacy: (n, {SUPPLIER_NAME: name, SUPPLIER_TAX: "-" if missing else "123", SUPPLIER_CONTACT: "",
                                                              SUPPLIER_PHONE: "", SUPPLIER_ADDRESS: "o'neil st", SUPPLIER_MISSING: missing,
                                                              SUPPLIER_CONFIRM: confirm, SUPPLIER_LEGACY: legacy})
    suppliers = [supplier(2, "Shop A", "", "", "s1"), supplier(3, "Shop B", "เลขภาษี", "", "s2")]
    plan = build_plan(units, products, suppliers)
    assert plan["units"]["bag"]["final"] == "sack" and plan["units"]["bag"]["basis"] == "unconfirmed"
    assert plan["units"]["pc"]["final"] == "pc"
    assert [p["outcome"] for p in plan["products"]] == ["move", "skip", "unclassified", "unclassified"], plan["products"]
    assert plan["products"][0]["unit"] == "sack"
    assert [s["outcome"] for s in plan["suppliers"]] == ["import", "incomplete"]
    assert plan["blanks"] == {"units": 3, "products": 4, "suppliers": 2} and not can_write_real_sql(plan)
    assert len(plan["problems"]) == 2 and counts(plan)["units_final"] == 2

    # Confirmed decisions: merge by name, a bad merge target, a skip, and supplier decisions.
    units = [(2, {UNIT_LABEL: "bag", UNIT_PROPOSAL: "", UNIT_CONFIRM: "bag"})]
    products = [product(2, "Cement A", "bag", "", MOVE, "p1"), product(3, "cement   a", "bag", "", "รวมกับ Cement A", "p2"),
                product(4, "Sand", "bag", "", "รวมกับ Nothing", "p3"), product(5, "Old", "bag", "", "ไม่ย้าย", "p4")]
    suppliers = [supplier(2, "Shop A", "", MOVE, "s1"), supplier(3, "Shop B", "เลขภาษี", MOVE, "s2"), supplier(4, "Shop C", "", "ไม่ย้าย", "s3"),
                 supplier(5, "Shop D", "", "maybe", "s4")]
    plan = build_plan(units, products, suppliers)
    assert [p["outcome"] for p in plan["products"]] == ["move", "merge", "unclassified", "skip"], plan["products"]
    assert [s["outcome"] for s in plan["suppliers"]] == ["import", "import", "skip", "unclassified"]
    assert counts(plan)["suppliers_missing"] == 1 and plan["blanks"] == {"units": 0, "products": 0, "suppliers": 0}
    assert not can_write_real_sql(plan), "unclassified rows block the real SQL"
    plan["problems"] = []
    assert can_write_real_sql(plan)
    sql = build_sql(plan, "00000000-0000-4000-a000-000000000001")
    assert sql.startswith("-- ") and "begin;" in sql and sql.rstrip().endswith("commit;") and "o''neil st" in sql
    assert "on conflict (legacy_id)" in sql and sql.count("insert into") == 3
    assert ranges([1, 2, 3, 7, 9, 10]) == "1-3, 7, 9-10"
    print("self-check ok")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dir", default=".docs/legacy-master-data", help="folder holding the 3 CSVs and receiving the outputs")
    parser.add_argument("--actor", help="staff uuid written as created_by; required to write SQL")
    parser.add_argument("--dry-run", action="store_true", help="classify with the proposal columns as provisional; never writes the real SQL")
    parser.add_argument("--allow-unconfirmed-for-local-test", action="store_true",
                        help="with --dry-run: also write import-LOCAL-TEST-<date>.sql for a disposable local database")
    parser.add_argument("--self-check", action="store_true", help="assert the classification on an inline fixture and exit")
    parser.add_argument("--json", action="store_true", help="print the counts as JSON")
    args = parser.parse_args()
    if args.self_check:
        self_check()
        return 0
    if args.allow_unconfirmed_for_local_test and not args.dry_run:
        parser.error("--allow-unconfirmed-for-local-test needs --dry-run")
    folder, today = Path(args.dir), datetime.date.today().isoformat()
    plan = build_plan(read_rows(folder / "units.csv"), read_rows(folder / "products.csv"), read_rows(folder / "suppliers.csv"))
    writes_sql = args.allow_unconfirmed_for_local_test or (not args.dry_run and can_write_real_sql(plan))
    if not args.dry_run and not can_write_real_sql(plan):
        print(f"Refusing to write the real SQL: blank ยืนยัน cells {plan['blanks']}, unclassified rows {len(plan['problems'])}. "
              "Run with --dry-run to see the report.", file=sys.stderr)
        return 2
    if writes_sql and not (args.actor and UUID_RE.match(args.actor)):
        parser.error("--actor <staff uuid> is required to write SQL")
    report_path = folder / (f"import-dry-run-{today}.md" if args.dry_run else f"import-report-{today}.md")
    report_path.write_text(report(plan, args.dry_run, args.allow_unconfirmed_for_local_test), encoding="utf-8")
    print(f"report: {report_path}")
    if writes_sql:
        sql_path = folder / (f"import-LOCAL-TEST-{today}.sql" if args.allow_unconfirmed_for_local_test else f"import-{today}.sql")
        sql_path.write_text(build_sql(plan, args.actor), encoding="utf-8")
        print(f"sql: {sql_path}")
    if args.json:
        c = counts(plan)
        print(json.dumps({k: {f"{a}/{b}": n for (a, b), n in v.items()} if isinstance(v, Counter) else v for k, v in c.items()}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
