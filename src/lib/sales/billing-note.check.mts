import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const { bankKey, billingNoteInput, companyAccountsSchema, billingNoteInputSchema, billingNoteProblems, billingNoteReadiness, billingNoteState, billingNoteTotal, formatBillingNoteNumber,
  itemCents, knownBanks, parseBillingNoteNumber, paymentAccountsSchema, startBillingNote } = loadWith({})("lib/sales/billing-note.ts") as typeof import("./billing-note");

// The module runs in its own realm, so values are compared by what they hold.
const same = (actual: unknown, expected: unknown) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

// The number: always four digits, never zero, and one way to write each number.
assert.equal(formatBillingNoteNumber("70", 5), "INV70-0005");
assert.equal(formatBillingNoteNumber("70", 1000), "INV70-1000");
same(parseBillingNoteNumber("INV70-0005"), { year: "70", sequence: 5 });
same(parseBillingNoteNumber("INV70-1000"), { year: "70", sequence: 1000 });
for (const wrong of ["INV70-0000", "INV70-005", "INV70-00005", "INV70-10000", "INV2570-0005", "inv70-0005", "INV70-0005 ", "BKP-I70-0001", ""]) assert.equal(parseBillingNoteNumber(wrong), null, wrong);

// The logo follows the bank, however its name is typed, and never a branch name.
for (const { key, name } of knownBanks) assert.equal(bankKey(name), key);
for (const [typed, key] of [["กสิกรไทย", "kbank"], [" ธ.กรุงศรีอยุธยา", "bay"], ["ธนาคาร กรุงเทพ จำกัด (มหาชน)", "bbl"], ["ธนาคารกรุงศรีอยุธยา สาขากรุงเทพ", "bay"]] as const) assert.equal(bankKey(typed), key, typed);
for (const typed of ["ธนาคารกรุงไทย", "ธนาคารออมสิน สาขากรุงเทพ", "ธนาคารตัวอย่าง ก", ""]) assert.equal(bankKey(typed), undefined, typed);

// The first note of the system or of a year starts blank; the series is not assumed to restart.
assert.equal(startBillingNote(null, undefined).sequence, "");
assert.equal(startBillingNote(6, "คุณสมหญิง ตัวอย่าง").sequence, "0006");
assert.equal(startBillingNote(6, "คุณสมหญิง ตัวอย่าง").seller_name, "คุณสมหญิง ตัวอย่าง");

// Amounts: more than zero, two decimals, and a total that skips what cannot be read yet.
assert.equal(itemCents("42000"), "4200000");
assert.equal(itemCents("0.01"), "1");
for (const wrong of ["", "0", "0.00", "-5", "1.234", "abc", "99999999999999999"]) assert.equal(itemCents(wrong), null, wrong);
assert.equal(billingNoteTotal([{ amount: "42000" }, { amount: "18000.50" }, { amount: "" }, { amount: "x" }]), "6000050");
assert.equal(billingNoteTotal([]), "0");

const draft = { ...startBillingNote(5, ""), items: [{ title: " หลังคาโรงรถ ", detail: "", amount: "42000", remark: "" }] };
same(billingNoteProblems(draft), []);
const input = billingNoteInput(draft, "70");
assert.equal(input?.number, "INV70-0005");
assert.equal(input?.items[0].title, "หลังคาโรงรถ");
assert.equal(input?.items[0].amount_cents, "4200000");
assert.equal(input?.instalment_from, null);
assert.equal(input?.payment_contact, "", "no contact in the company setting prints a dash");
assert.equal(billingNoteInput({ ...draft, payment_contact: startBillingNote(5, "", "คุณตัวอย่าง 000").payment_contact }, "70")?.payment_contact, "คุณตัวอย่าง 000");
assert.ok(input && !("amount_cents" in input) && !("sequence" in input), "the client sends no total");
assert.equal(billingNoteInput({ ...draft, sequence: "5" }, "70")?.number, "INV70-0005", "digits typed without zeros are the same number");

// Blank and wrong places, in the order of the paper.
const ids = (change: Partial<typeof draft>) => billingNoteProblems({ ...draft, ...change }).map(place => place.id);
same(ids({ sequence: "", payment_condition: " ", items: [{ title: "", detail: "", amount: "0", remark: "" }] }), ["note-sequence", "note-title-0", "note-amount-0", "note-payment_condition"]);
same(ids({ sequence: "0000" }), ["note-sequence"]);
same(ids({ instalment_from: "1" }), ["note-instalment_to"]);
same(ids({ instalment_to: "2" }), ["note-instalment_from"]);
same(ids({ instalment_from: "3", instalment_to: "2" }), ["note-instalment_to"]);
same(ids({ instalment_from: "1", instalment_to: "2" }), []);
assert.equal(billingNoteInput({ ...draft, instalment_from: "3", instalment_to: "2" }, "70"), null);

// The server reads the same rules again.
assert.ok(input && billingNoteInputSchema.safeParse(input).success);
for (const change of [{ number: "INV70-000" }, { items: [] }, { items: Array(21).fill(input?.items[0]) }, { instalment_from: 1 }, { instalment_from: 2, instalment_to: 1 },
  { payment_condition: "" }, { category: "x".repeat(101) }, { payment_contact: "x".repeat(201) }, { items: [{ ...input?.items[0], amount_cents: "-100" }] }]) {
  assert.equal(billingNoteInputSchema.safeParse({ ...input, ...change }).success, false, JSON.stringify(change).slice(0, 80));
}
const account = { bank: "ธนาคารตัวอย่าง", account_name: "Synthetic", account_number: "000-0-00000-1" };
assert.ok(paymentAccountsSchema.safeParse([]).success);
assert.ok(paymentAccountsSchema.safeParse(Array(6).fill(account)).success);
assert.equal(paymentAccountsSchema.safeParse(Array(7).fill(account)).success, false);
assert.equal(paymentAccountsSchema.safeParse([{ ...account, bank: " " }]).success, false);
// Only the four banks can be saved, one account each. A note issued with another one still opens, by the rule above.
const four = knownBanks.map(({ name }) => ({ ...account, bank: name }));
assert.ok(companyAccountsSchema.safeParse(four).success);
assert.ok(companyAccountsSchema.safeParse(four.slice(1)).success, "a bank may be left out");
for (const wrong of [[], [account], [...four, account], [...four, four[0]], [{ ...four[0], account_number: "" }]]) assert.equal(companyAccountsSchema.safeParse(wrong).success, false);

// Readiness and the card's state; the first that applies wins.
const done = (status: "draft" | "reserved" | "contracted" | "completed" | "cancelled", isIssuerReady: boolean, accountCount: number) =>
  billingNoteReadiness({ status, isIssuerReady, accountCount }).map(need => need.isDone);
same(done("contracted", true, 1), [true, true, true]);
same(done("completed", true, 6), [true, true, true]);
same(done("reserved", true, 0), [false, true, false]);
same(done("draft", false, 0), [false, false, false]);
const state = (status: "reserved" | "contracted" | "cancelled", canIssue: boolean, accountCount: number, noteCount: number) =>
  billingNoteState({ status, canIssue, noteCount, needs: billingNoteReadiness({ status, isIssuerReady: true, accountCount }) });
assert.equal(state("cancelled", false, 0, 3), "cancelled");
assert.equal(state("contracted", false, 0, 0), "no-right");
assert.equal(state("reserved", true, 1, 0), "missing");
assert.equal(state("contracted", true, 0, 2), "missing");
assert.equal(state("contracted", true, 1, 0), "empty");
assert.equal(state("contracted", true, 1, 1), "ready");
console.log("Billing note: numbers, amounts, blank places, readiness and card states");
