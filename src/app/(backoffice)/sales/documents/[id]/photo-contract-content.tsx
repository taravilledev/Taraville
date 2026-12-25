import type { z } from "zod";
import type { agreementPayloadSchema } from "@/lib/sales/agreement-models";
import { contractEndDate, type ContractPaper } from "@/lib/sales/contract-paper";
import { freeDesignText } from "@/lib/sales/design-fees";
import { formatMoney } from "@/lib/sales/money";
import { contractMoneyText } from "./contract-money-text";
import type { ContractEdit, ContractField } from "./contract-edit";
import { asPrinted, type PaperWord } from "./paper-word";
import type { ReactNode } from "react";
import styles from "../../[id]/tasks/contract-paper.module.css";

type Payload = z.infer<typeof agreementPayloadSchema>;
const dateText = (date?: string) => date ? new Date(date + "T00:00:00Z").toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "________________";
type Edited = (name: ContractField, shown: ReactNode, at?: number) => ReactNode;
/** `edited` is given while the contract is typed: the names of both parties come from page 1, the witnesses are typed on the first page that prints them. */
export function ContractSignatures({ employer, paper, edited }: { employer?: string; paper?: ContractPaper; edited?: Edited }) {
  return <div className={styles.signatures}>{([
    ["ผู้ว่าจ้าง", employer, "full_name"], ["ผู้รับจ้าง", paper?.contractor_representative, "contractor_representative"],
    ["พยานฝ่ายผู้ว่าจ้าง", paper?.witness_1, "witness_1"], ["พยานฝ่ายผู้รับจ้าง", paper?.witness_2, "witness_2"],
  ] as const).map(([label, name, field]) => <div key={label}>ลงชื่อ ____________________ {label}<br />{edited ? <>({edited(field, name || "____________________")})</> : name ? `(${name})` : "(____________________)"}</div>)}</div>;
}
function NumberedClauses({ clauses, start = 15 }: { clauses: string[]; start?: number }) {
  return clauses.length ? <ol className={styles.text} start={start}>{clauses.map((clause, index) => <li key={index}>{clause}</li>)}</ol> : null;
}
function AnnexNotes({ conditions, notes, edit }: { conditions: string; notes: string; edit?: ContractEdit }) {
  return <>{(edit || conditions) && <section><h4>เงื่อนไข</h4><p className={styles.text}>{edit ? edit.place("conditions") : conditions}</p></section>}
    {(edit || notes) && <section><h4>หมายเหตุ</h4><p className={styles.text}>{edit ? edit.place("notes") : notes}</p></section>}</>;
}
export function ContractAddendumContent({ payload }: { payload: Payload }) {
  const addendum = payload.text_addendum;
  if (!addendum) return null;
  return <article className={styles.sheet} aria-label="บันทึกข้อตกลงแนบท้ายสัญญา">
    <h3 className={styles.center}>บันทึกข้อตกลงแนบท้ายสัญญา</h3>
    <p>อ้างอิงสัญญาเลขที่ {payload.contract_number} · วันที่ {dateText(addendum.date)}</p>
    <p>ผู้ว่าจ้าง {payload.customer?.full_name || "________________"}</p>
    <NumberedClauses clauses={addendum.extra_clauses} start={1} /><AnnexNotes conditions={addendum.conditions} notes={addendum.notes} />
    <ContractSignatures employer={payload.customer?.full_name} paper={payload.contract_paper} />
  </article>;
}
export function PhotoContractContent({ payload, number, notice, edit, word = asPrinted }: { payload: Payload; number?: string | null; notice?: string; edit?: ContractEdit; word?: PaperWord }) {
  const paper = payload.contract_paper!;
  const rows = payload.schedule ?? [];
  const hasAnnex = !!edit || !!(paper.conditions || paper.notes);
  const customer = payload.customer;
  const end = contractEndDate(payload.start_date ?? "", paper.duration_days);
  const house = payload.house;
  const credit = payload.credit_cents ?? "0";
  const net = rows.reduce((sum, row) => sum + BigInt(row.net_cents), BigInt(0));
  const total = payload.total_cents ?? "0";
  const deposit = rows[0];
  const workRows = rows.slice(1);
  const workGross = workRows.reduce((sum, row) => sum + BigInt(row.gross_cents), BigInt(0));
  const hasPaymentTerm = paper.payment_due_days === 30;
  const line = (value?: string) => <span className={styles.blank}>{value || "________________"}</span>;
  const place: Edited = (name, shown, at) => edit ? edit.place(name, at) : shown;
  const again: Edited = (name, shown, at) => edit ? edit.again(name, shown, at) : shown;
  const quoted = (name: string, shown: ReactNode) => word("sale", name, shown);
  const amount = (cents: string, pressed: (shown: ReactNode) => ReactNode = shown => shown) => <>{pressed(line(formatMoney(cents)))} บาท ({contractMoneyText(cents)})</>;
  const pageNumber = (position: number) => <p className={styles.photoPageNumber}>{position}</p>;
  const signatures = <ContractSignatures employer={customer?.full_name} paper={paper} edited={edit && again} />;
  const sheet = `${styles.sheet} ${styles.photoSheet} ${edit ? "@container" : ""}`;
  const stateNotice = notice && <p className={styles.notice}>{notice}</p>;
  return <div className={styles.pages} aria-label="ตัวอย่างสัญญาแบบเอกสาร">
    <article className={sheet} aria-label="สัญญา หน้า 1">{stateNotice}
      <h3 className={styles.contractTitle}>สัญญารับเหมาก่อสร้าง</h3>
      <div className={styles.documentMeta}><p>เลขที่สัญญา {line(number || "ยังไม่ออกเลข")}</p>
        <p>ทำที่ {place("signing_place", line(paper.signing_place))}</p><p>วันที่ {place("signing_date", line(dateText(paper.signing_date)))}</p></div>
      <div className={styles.legalBody}>
        <p>สัญญาฉบับนี้ทำขึ้นระหว่าง {place("full_name", line(customer?.full_name))} เลขประจำตัวประชาชน {place("employer_national_id", line(paper.employer_national_id))}
          ที่อยู่ {place("employer_address", line(paper.employer_address))} โทรศัพท์ {place("phone", line(customer?.phone))} ซึ่งต่อไปในสัญญานี้เรียกว่า <strong>“ผู้ว่าจ้าง”</strong> ฝ่ายหนึ่ง</p>
        <p>กับ {place("contractor_name", line(paper.contractor_name))} โดย {place("contractor_representative", line(paper.contractor_representative))} เลขประจำตัวประชาชนผู้แทน {place("contractor_national_id", line(paper.contractor_national_id))}
          ที่อยู่ {place("contractor_address", line(paper.contractor_address))} ซึ่งต่อไปในสัญญานี้เรียกว่า <strong>“ผู้รับจ้าง”</strong> อีกฝ่ายหนึ่ง</p>
        <p>ทั้งสองฝ่ายตกลงทำสัญญารับเหมาก่อสร้าง โดยมีรายละเอียดข้อมูลและค่าจ้างดังต่อไปนี้</p>
        <p><strong>ข้อ 1.</strong> ผู้ว่าจ้างตกลงจ้าง และผู้รับจ้างตกลงรับจ้าง {quoted("model", line(house?.model))} ตามรายละเอียดแบบและเอกสารแนบท้ายสัญญา
          {house && <> จำนวน {quoted("stories", line(house.stories))} ชั้น {quoted("bedrooms", line(house.bedrooms))} ห้องนอน {quoted("bathrooms", line(house.bathrooms))} ห้องน้ำ {quoted("kitchens", line(house.kitchens))} ห้องครัว พื้นที่ใช้สอย {quoted("usable_area", line(house.usable_area))} ตร.ม.</>}</p>
        <p className={styles.subClause}>1.1) สถานที่ก่อสร้าง ตั้งอยู่ที่ {place("site_address", line(customer?.site_address))}</p>
        <p className={styles.subClause}>1.2) กำหนดงานแล้วเสร็จ {place("duration_days", line(paper.duration_days))} วัน โดยเริ่มตั้งแต่วันที่ {place("start_date", line(dateText(payload.start_date)))} ถึงวันที่ {line(dateText(end))}</p>
        <p><strong>ข้อ 2.</strong> ผู้ว่าจ้างตกลงชำระค่าจ้างตามรายละเอียดในข้อ 1 รวมทั้งสิ้น {amount(total, shown => quoted("price", shown))} โดยมีรายละเอียดการชำระดังนี้</p>
        <p className={styles.subClause}>2.1) {payload.design_fee_free ? freeDesignText : payload.design_fee_separate ? "ค่าออกแบบชำระแยกตามใบแจ้งชำระค่าออกแบบ" : <>ค่าออกแบบที่รับชำระแล้ว {amount(credit, shown => word("paid", "design_fee", shown))} เป็นส่วนหนึ่งของค่าจ้างรวม และนำไปหักเป็นเครดิตตามตารางงวดแนบท้าย</>}</p>
        {deposit && <p className={styles.subClause}>2.2) งวดมัดจำวันลงนามสัญญา {amount(deposit.gross_cents, shown => again("percent", shown, 0))}</p>}
        <p className={styles.subClause}>2.3) ค่าจ้างงวดงานที่เหลือ {amount(workGross.toString())} แบ่งเป็น {line(String(workRows.length))} งวด ตามความคืบหน้าของงานดังนี้</p>
        <div className={styles.paymentClauses}>{workRows.map((row, index) => <p key={row.position}>
          <strong>{index === workRows.length - 1 ? "งวดสุดท้าย" : `งวดที่ ${index + 1}`}</strong> {place("label", row.label, index + 1)}
          {(edit || row.progress_percent != null) && <> เมื่อความคืบหน้างาน {place("progress", line(String(row.progress_percent)), index + 1)}%</>} เป็นเงิน {line(formatMoney(row.gross_cents))} บาท
          {row.basis_points != null && <> หรือ {place("percent", line(String(row.basis_points / 100)), index + 1)}% ของค่าจ้างรวม</>}{edit?.removeRow(index + 1)}
          {(edit || row.work_description) && <span className={styles.workDescription}>{place("work_description", row.work_description, index + 1)}</span>}
        </p>)}</div>{edit?.add("rows")}
        {hasPaymentTerm && <p className={styles.paymentTerm}>การชำระงวดงานที่ต้องตรวจรับ ให้ชำระภายใน 30 วันปฏิทินนับจากวันที่ตรวจรับงานจริงตามที่บันทึกไว้ในระบบ ทั้งนี้งวดมัดจำ{!payload.design_fee_free && "และค่าออกแบบ"}เป็นไปตามเงื่อนไขของรายการนั้น</p>}
      </div>
      {pageNumber(1)}
    </article>
    <article className={sheet} aria-label="สัญญา หน้า 2">{stateNotice}
      <div className={styles.legalBody}>
        {/* Contracts saved before ADR 0086 keep the company text they were issued with. */}
        {payload.contract_text ? <>
          {!payload.contract_text_approved && <p className={styles.notice}>รอตรวจข้อความบริษัท · ข้อ 3–14 และถ้อยคำที่ยังอ่านไม่ครบต้องตรวจต้นฉบับก่อนใช้กับธุรกรรมจริง</p>}
          <h4>ข้อสัญญามาตรฐานของบริษัท</h4>
          <p className={styles.text}>{payload.contract_text}</p>
          <NumberedClauses clauses={paper.extra_clauses} />
        </> : (edit || paper.extra_clauses.length > 0) && <>
          <h4>ข้อสัญญา</h4>
          {paper.extra_clauses.map((clause, index) => <p key={index} className={styles.text}><strong>ข้อสัญญาที่ {index + 1}</strong> {place("clause", clause, index)}</p>)}{edit?.add("clauses")}
        </>}
      </div>
      <p className={styles.executionNote}>สัญญานี้ทำขึ้นเป็นสองฉบับ มีข้อความถูกต้องตรงกันทุกประการ คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจข้อความในสัญญานี้โดยตลอดแล้ว เห็นว่าถูกต้องตรงตามเจตนาของตน จึงได้ลงลายมือชื่อและประทับตราเป็นสำคัญ (ถ้ามี) ไว้เป็นหลักฐานต่อหน้าพยาน และต่างเก็บรักษาไว้ฝ่ายละฉบับ</p>
      {edit ? <ContractSignatures employer={customer?.full_name} paper={paper} edited={(name, shown) => name.startsWith("witness") ? edit.place(name) : edit.again(name, shown)} /> : signatures}{pageNumber(2)}
    </article>
    <article className={sheet} aria-label="สัญญา หน้า 3">{stateNotice}
      <h3 className={styles.contractTitle}>บันทึกข้อตกลงแนบท้ายสัญญา</h3>
      <dl className={styles.annexHeader}>
        <div><dt>วันที่</dt><dd>{again("signing_date", line(dateText(paper.signing_date)))}</dd></div>
        <div><dt>สัญญาเลขที่</dt><dd>{line(number || "ยังไม่ออกเลข")}</dd></div>
        <div><dt>ผู้รับจ้าง</dt><dd>{again("contractor_name", line(paper.contractor_name))}</dd></div>
        <div><dt>ชื่อลูกค้า</dt><dd>{again("full_name", line(customer?.full_name))}</dd></div>
        <div className={styles.annexFull}><dt>สถานที่</dt><dd>{again("site_address", line(customer?.site_address))}</dd></div>
        <div><dt>แบบบ้าน</dt><dd>{quoted("model", line(house?.model))}</dd></div>
        <div><dt>พื้นที่ใช้สอย</dt><dd>{quoted("usable_area", line(house?.usable_area))} ตร.ม.</dd></div>
        <div className={styles.annexFull}><dt>ลักษณะบ้าน</dt><dd>{quoted("stories", line(house?.stories))} ชั้น · {quoted("bedrooms", line(house?.bedrooms))} ห้องนอน · {quoted("bathrooms", line(house?.bathrooms))} ห้องน้ำ · {quoted("kitchens", line(house?.kitchens))} ห้องครัว</dd></div>
        <div className={styles.annexFull}><dt>ราคา (บาท)</dt><dd>{quoted("price", line(formatMoney(total)))} ({contractMoneyText(total)})</dd></div>
      </dl>
      <div className={styles.tableScroll}><table className={`${styles.table} ${styles.photoTable}`}>
        <colgroup><col className={styles.instalmentColumn} /><col className={styles.progressColumn} /><col /><col className={styles.amountColumn} /><col className={styles.dateColumn} /></colgroup>
        <thead><tr><th scope="col">งวด</th><th scope="col">% งาน</th><th scope="col">งานที่ดำเนินการ</th><th scope="col">จำนวนเงิน (บาท)</th><th scope="col">วันที่ชำระ</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.position}>
          <th scope="row">{index === 0 ? "มัดจำ" : index}</th><td>{row.progress_percent == null ? "—" : index ? again("progress", `${row.progress_percent}%`, index) : `${row.progress_percent}%`}</td>
          <td>{(index ? again : place)("label", row.label, index)}{(row.work_description || (edit && !index)) && <span className={styles.workDescription}>{(index ? again : place)("work_description", row.work_description, index)}</span>}</td>
          <td>{formatMoney(row.gross_cents)}</td><td aria-label="เว้นไว้เขียนบนกระดาษ"></td>
        </tr>)}</tbody><tfoot><tr><th scope="row" colSpan={3}>รวมค่าจ้างตามสัญญา</th><td>{formatMoney(total)}</td><td /></tr></tfoot>
      </table></div>
      <div className={styles.creditSummary}><p>{payload.design_fee_free ? freeDesignText : payload.design_fee_separate ? "ค่าออกแบบชำระแยกตามใบแจ้งชำระค่าออกแบบ" : `หักเครดิตค่าออกแบบที่รับชำระแล้ว ${formatMoney(credit)} บาท`}</p><p><strong>ยอดชำระเพิ่มรวม {formatMoney(net.toString())} บาท</strong></p>
        {rows.some(row => row.credit_cents !== "0") && <p>การใช้เครดิตรายงวด: {rows.filter(row => row.credit_cents !== "0").map(row => `${row.label} หัก ${formatMoney(row.credit_cents)} บาท คงชำระ ${formatMoney(row.net_cents)} บาท`).join(" · ")}</p>}
        <p>สัดส่วนค่าจ้าง (% เงิน): {edit ? rows.map((row, index) => <span key={row.position}>{index > 0 && " · "}{row.label} {index ? edit.again("percent", `${row.basis_points! / 100}%`, index) : <>{edit.place("percent", 0)}%</>}</span>)
          : rows.map(row => `${row.label} ${row.basis_points == null ? "—" : `${row.basis_points / 100}%`}`).join(" · ")}</p>
      </div>
      {hasPaymentTerm && <p className={styles.paymentTerm}>งวดงานชำระภายใน 30 วันปฏิทินหลังวันที่ตรวจรับงานจริง · ช่องวันที่ชำระเว้นไว้บันทึกการชำระบนกระดาษ</p>}
      <p className={styles.constructionDates}>เริ่มก่อสร้าง {again("start_date", line(dateText(payload.start_date)))} · ระยะเวลา {again("duration_days", line(paper.duration_days))} วัน · สิ้นสุด {line(dateText(end))}</p>
      <p className={styles.annexReference}>ข้อตกลงแนบท้ายฉบับนี้เป็นส่วนหนึ่งของสัญญารับเหมาก่อสร้าง ลงวันที่ {again("signing_date", line(dateText(paper.signing_date)))}</p>
      {signatures}{pageNumber(3)}
    </article>
    {hasAnnex && <article className={sheet} aria-label="สัญญา หน้า 4">{stateNotice}
      <h3 className={styles.contractTitle}>บันทึกข้อตกลงแนบท้ายสัญญา (1)</h3>
      <p className={styles.documentMeta}>วันที่ {again("signing_date", dateText(paper.signing_date))}</p>
      <p><strong>รับจ้าง {quoted("model", house?.model || "________________")}</strong></p>
      <AnnexNotes conditions={paper.conditions} notes={paper.notes} edit={edit} />
      <p className={styles.annexReference}>หนังสือแนบท้ายฉบับนี้เป็นส่วนหนึ่งของสัญญารับเหมาก่อสร้าง เลขที่ {line(number || "ยังไม่ออกเลข")} ลงวันที่ {again("signing_date", line(dateText(paper.signing_date)))}</p>
      {signatures}{pageNumber(4)}
    </article>}
  </div>;
}
