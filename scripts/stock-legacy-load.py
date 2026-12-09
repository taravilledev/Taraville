#!/usr/bin/env python3
"""Turn the legacy products.csv and suppliers.csv into one SQL file that fills private.stock_legacy_items (ADR 0074, plan B16).

    python3 scripts/stock-legacy-load.py --dir .docs/legacy-master-data --out .docs/legacy-master-data/legacy-picker-load.sql

--dir also holds hq.db (the legacy dump as SQLite), read for each product's old-system balance and latest supplier (B16b).
The output holds real supplier tax ids and phones, so --out must be git-ignored (refused otherwise). This script holds no data and prints counts only.
Rerunnable: on conflict (kind, legacy_id) the SQL refreshes only legacy_balance and last_supplier, so decisions already made are never touched.
Running the output on production is a separate R0 step.
"""
import argparse
import csv
import os
import re
import sqlite3
import subprocess
import sys
import unicodedata
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


ROUNDED = [0]


def fail(message):
    sys.exit(f"stock-legacy-load: {message}")


def read(path):
    with open(path, encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def text(row, column, number, limit):
    value = (row.get(column) or "").strip()
    if "\x00" in value:
        fail(f"{os.path.basename(number[0])} row {number[1]}: NUL byte in {column!r}")
    if len(value) > limit:
        fail(f"{os.path.basename(number[0])} row {number[1]}: {column!r} is longer than {limit}")
    return value or None


def optional(value):
    """The legacy system wrote "-" (or zeros) for an unknown tax id, contact, phone or address: keep those empty."""
    return None if value is not None and set(value) <= set("-—0 ") else value


def scaled(row, column, factor, number):
    """Baht text to an integer in 1/factor baht, exactly; None when empty."""
    value = (row.get(column) or "").strip()
    if not value:
        return None
    try:
        amount = Decimal(value) * factor
    except InvalidOperation:
        fail(f"{os.path.basename(number[0])} row {number[1]}: {column!r} is not a number")
    if amount != amount.to_integral_value():  # more decimals than the column keeps: round half up and count it
        ROUNDED[0] += 1
    return int(amount.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def day(row, column, number):
    value = (row.get(column) or "").strip()
    if not value:
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        fail(f"{os.path.basename(number[0])} row {number[1]}: {column!r} is not YYYY-MM-DD")


def count(row, column, number):
    value = (row.get(column) or "").strip()
    if not value.isdigit():
        fail(f"{os.path.basename(number[0])} row {number[1]}: {column!r} is not a whole number")
    return int(value)


def literal(value):
    if value is None:
        return "null"
    if isinstance(value, (int, Decimal)):
        return str(value)
    return "'" + value.replace("'", "''") + "'"


COLUMNS = ("kind", "legacy_id", "name", "business", "unit_label", "times_bought", "last_bought", "last_price_centi",
           "total_cents", "dup_group", "tax_id", "contact", "phone", "address", "legacy_balance", "last_supplier")


def stock_hints(path):
    """Per legacy product id: (quantity bought − quantity issued, supplier name on the latest purchase). The old system issued almost every
    purchase straight to a job, so most balances are 0 and some are negative; the picker shows only a positive one, as a hint for the count."""
    if not os.path.isfile(path):
        fail(f"{path} is missing")
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    balance = {pid: Decimal(str(round(qty, 3))) for pid, qty in db.execute(
        "select productId, sum(case when status = 'IN' then amount else -amount end) from txProduct group by productId")}
    supplier = dict(db.execute("""select productId, name from (
        select t.productId, s.name, row_number() over (partition by t.productId order by p.orderedAt desc, p.createdAt desc, p.id) n
        from txProduct t join purchaseOrder p on p.id = t.purchaseOrderId join supplier s on s.id = p.supplierId) where n = 1"""))
    db.close()
    return balance, supplier


def products(path):
    out, nulled = [], 0
    for index, row in enumerate(read(path), start=2):
        n = (path, index)
        price = scaled(row, "ราคาล่าสุด", 10000, n)
        if price is not None and price < 0:  # a negative last price is bad data; the column refuses it
            price, nulled = None, nulled + 1
        out.append(dict(kind="product", legacy_id=text(row, "legacy_id", n, 200), name=text(row, "ชื่อสินค้า", n, 200),
                        business=text(row, "ธุรกิจ", n, 200), unit_label=text(row, "หน่วย", n, 50),
                        times_bought=count(row, "จำนวนครั้งที่ซื้อ", n), last_bought=day(row, "ซื้อล่าสุด", n), last_price_centi=price))
    group_duplicates(out)
    return out, nulled


def name_key(name):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", name)).casefold()


def group_duplicates(rows):
    """One duplicate-name group per product name across both businesses, since the new catalog is one list (ADR 0074 decision 5).
    Names match ignoring spaces and case. The CSV's own "กลุ่มชื่อซ้ำ" column was made per business, so it is not used."""
    members = defaultdict(list)
    for row in rows:
        members[name_key(row["name"])].append(row)
    for key, group in members.items():
        for row in group:
            row["dup_group"] = key if len(group) > 1 else None


def suppliers(path):
    out = []
    for index, row in enumerate(read(path), start=2):
        n = (path, index)
        out.append(dict(kind="supplier", legacy_id=text(row, "legacy_id", n, 200), name=text(row, "ชื่อผู้ขาย", n, 200),
                        times_bought=count(row, "จำนวนบิล", n), last_bought=day(row, "ซื้อล่าสุด", n),
                        total_cents=scaled(row, "ยอดรวม (บาท)", 100, n), tax_id=optional(text(row, "เลขผู้เสียภาษี", n, 30)),
                        contact=optional(text(row, "ผู้ติดต่อ", n, 200)), phone=optional(text(row, "โทร", n, 50)),
                        address=optional(text(row, "ที่อยู่", n, 500))))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dir", required=True, help="folder holding products.csv and suppliers.csv")
    parser.add_argument("--out", required=True, help="SQL file to write; must be git-ignored")
    args = parser.parse_args()
    out_dir = os.path.dirname(os.path.abspath(args.out))
    if not os.path.isdir(out_dir):
        fail("the folder of --out does not exist")
    if subprocess.run(["git", "check-ignore", "-q", os.path.abspath(args.out)], cwd=out_dir).returncode != 0:
        fail("--out is not git-ignored; the file holds real supplier data and must never be committed")
    product_rows, nulled = products(os.path.join(args.dir, "products.csv"))
    balance, supplier = stock_hints(os.path.join(args.dir, "hq.db"))
    for row in product_rows:
        row["legacy_balance"] = balance.get(row["legacy_id"])
        name = (supplier.get(row["legacy_id"]) or "").strip()
        row["last_supplier"] = name[:200] or None
    supplier_rows = suppliers(os.path.join(args.dir, "suppliers.csv"))
    rows = product_rows + supplier_rows
    for kind in ("product", "supplier"):
        ids = [r["legacy_id"] for r in rows if r["kind"] == kind]
        if None in ids or len(ids) != len(set(ids)):
            fail(f"{kind} legacy_id is missing or repeated")
        if any(r["name"] is None for r in rows if r["kind"] == kind):
            fail(f"{kind} has a row without a name")
    if any(r["unit_label"] is None for r in product_rows):
        fail("a product has no unit")
    lines = ["begin;"]
    for start in range(0, len(rows), 200):
        values = ",\n".join("(" + ", ".join(literal(r.get(c)) for c in COLUMNS) + ")" for r in rows[start:start + 200])
        lines.append(f"insert into private.stock_legacy_items ({', '.join(COLUMNS)}) values\n{values}\non conflict (kind, legacy_id) do update "
                     "set legacy_balance = excluded.legacy_balance, last_supplier = excluded.last_supplier;")
    lines.append("commit;")
    fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    groups = {r["dup_group"] for r in product_rows if r["dup_group"]}
    print(f"products {len(product_rows)} (in {len(groups)} duplicate-name groups, {sum(1 for r in product_rows if r['dup_group'])} rows), "
          f"no price {sum(1 for r in product_rows if r['last_price_centi'] is None)} (of which negative, set empty: {nulled}), "
          f"no date {sum(1 for r in product_rows if r['last_bought'] is None)}")
    print(f"old-system balance: positive {sum(1 for r in product_rows if (r['legacy_balance'] or 0) > 0)}, "
          f"negative {sum(1 for r in product_rows if (r['legacy_balance'] or 0) < 0)}; "
          f"with a last supplier {sum(1 for r in product_rows if r['last_supplier'])}")
    print(f"suppliers {len(supplier_rows)}, no date {sum(1 for r in supplier_rows if r['last_bought'] is None)}")
    print(f"amounts rounded to the column's precision: {ROUNDED[0]}")
    print(f"wrote {len(rows)} rows to {args.out}")


main()
