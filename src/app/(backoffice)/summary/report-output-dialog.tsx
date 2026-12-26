"use client";

import { nativeDialogClass, nativeDialogHeaderClass, nativeDialogBodyClass } from "@/components/native-dialog-styles";
import { CloseButton } from "@/components/ui/icon-button";
import { useId, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { textActionClass } from "@/components/action-link-styles";
import { ProjectTable } from "./project-table";
import {
  amountState, collectionFilters, displayAmount, filterSummaryReportRows, selectSummaryReport, summaryCsv,
  summaryStages, updateSummarySelection, type SummaryReport,
} from "./summary-model";
import * as styles from "./summary-styles";
import paper from "./summary-print.module.css";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Props = { report: SummaryReport; title: string; today: string; csvHref: string; printHref: string };

// CSV and print take every filtered row straight away (the export route and ?print=1); the dialog is the optional "pick some projects" path.
export function ReportOutputDialog({ report, title, today, csvHref, printHref }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [filters, setFilters] = useState({ query: "", stage: "", money: "" });
  const [printReport, setPrintReport] = useState<SummaryReport | null>(null);
  const chosen = selectSummaryReport(report, selected);
  const count = chosen.rows.length;
  const visible = filterSummaryReportRows(report.rows, filters);
  const visibleSelectedCount = visible.filter(row => selected.has(row.id)).length;
  const hiddenSelectedCount = count - visibleSelectedCount;
  const isAllSelected = visible.length > 0 && visibleSelectedCount === visible.length;

  function exportSelection(mode: "csv" | "print") {
    if (!count) return;
    if (mode === "csv") {
      const url = URL.createObjectURL(new Blob([summaryCsv(chosen, true)], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `bkp-project-summary-${today}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      dialog.current?.close();
      toast.success("เริ่มดาวน์โหลดรายงาน CSV แล้ว");
      return;
    }
    dialog.current?.close();
    flushSync(() => setPrintReport(chosen));
    window.addEventListener("afterprint", () => setPrintReport(null), { once: true });
    window.print();
  }

  if (!report.rows.length) return <p className="m-0 text-sm text-warn-ink" role="note">ไม่มีโครงการตามตัวกรอง จึงยังส่งออกไม่ได้ · ลองล้างตัวกรองก่อน</p>;
  return <>
    <a className={buttonVariants({ variant: "outline", size: "auto" })} href={csvHref} download
      onClick={() => toast.success("เริ่มดาวน์โหลดรายงาน CSV แล้ว")}><Download aria-hidden="true" />ส่งออก CSV</a>
    <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={printHref} prefetch={false}><Printer aria-hidden="true" />พิมพ์ / PDF</Link>
    <button type="button" className={textActionClass} aria-haspopup="dialog" aria-controls="summary-output"
      onClick={() => { setPrintReport(null); dialog.current?.showModal(); }}>เลือกเฉพาะบางโครงการ…</button>
    <dialog ref={dialog} id="summary-output" className={`${nativeDialogClass} ${styles.selectionDialog}`} aria-labelledby="summary-output-title">
      <div className={nativeDialogHeaderClass}>
        <h2 id="summary-output-title">ส่งออกเฉพาะบางโครงการ</h2>
        <CloseButton onClick={() => dialog.current?.close()} />
      </div>
      <div className={`${nativeDialogBodyClass} ${styles.selectionBody}`}>
        <p className={styles.selectionCount} aria-live="polite">เลือก {count.toLocaleString("th-TH")} จาก {report.rows.length.toLocaleString("th-TH")} โครงการ</p>
        <dl className={styles.selectionTotals} aria-label="ยอดรวมโครงการที่เลือก (บาท)">
          {chosen.columns.map(column => <div key={column.key}>
            <dt>{column.label}</dt>
            <dd className={styles.money} data-state={amountState(column.key, column.total)}>{displayAmount(column.total)}</dd>
          </div>)}
        </dl>
        <fieldset className={styles.selectionGroup}>
          <legend>เลือกโครงการ</legend>
          <div className={styles.selectionFilters}>
            <Field>
              <FieldLabel htmlFor={`${id}-query`}>ค้นหาในรายการ</FieldLabel>
              <Input id={`${id}-query`} type="search" maxLength={150} placeholder="รหัสโครงการหรือชื่อลูกค้า" value={filters.query}
                onChange={event => setFilters({ ...filters, query: event.currentTarget.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-stage`}>ขั้นโครงการ</FieldLabel>
              <NativeSelect id={`${id}-stage`} value={filters.stage} onChange={event => setFilters({ ...filters, stage: event.currentTarget.value })}>
                <option value="">ทุกขั้น</option>
                {Object.entries(summaryStages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-money`}>กรองตามยอดเงิน</FieldLabel>
              <NativeSelect id={`${id}-money`} value={filters.money} onChange={event => setFilters({ ...filters, money: event.currentTarget.value })}>
                <option value="">ทุกโครงการ</option>
                {Object.entries(collectionFilters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <div className={styles.selectionTools}>
            <p aria-live="polite">พบ {visible.length.toLocaleString("th-TH")} โครงการ
              {hiddenSelectedCount > 0 && ` · เลือกไว้นอกผลที่แสดง ${hiddenSelectedCount.toLocaleString("th-TH")} โครงการ`}</p>
            {count > 0 && <button type="button" className={buttonVariants({ variant: "outline", size: "auto" })} onClick={() => setSelected(new Set())}>ล้างที่เลือกทั้งหมด</button>}
          </div>
          <label className={styles.selectionOption}>
            <input type="checkbox" checked={isAllSelected} disabled={!visible.length}
              ref={input => { if (input) input.indeterminate = visibleSelectedCount > 0 && !isAllSelected; }}
              onChange={event => {
                const isSelected = event.currentTarget.checked;
                setSelected(current => updateSummarySelection(current, visible.map(row => row.id), isSelected));
              }} />
            <strong>เลือกทั้งหมดที่แสดง</strong>
          </label>
          <div className={styles.selectionList}>
            {visible.length === 0 && <p className={styles.selectionEmpty}>ไม่พบโครงการตามเงื่อนไขในกล่องนี้</p>}
            {visible.map(row => <label className={styles.selectionOption} key={row.id}>
              <input type="checkbox" checked={selected.has(row.id)}
                onChange={event => {
                  const isSelected = event.currentTarget.checked;
                  setSelected(current => updateSummarySelection(current, [row.id], isSelected));
                }} />
              <span><strong>{row.code}</strong>{row.customer && <small>{row.customer}</small>}</span>
            </label>)}
          </div>
        </fieldset>
      </div>
      <div className={styles.selectionActions}>
        {count ? <>
          <button type="button" className={buttonVariants({ variant: "outline", size: "auto" })} onClick={() => exportSelection("csv")}><Download aria-hidden="true" />ดาวน์โหลด CSV</button>
          <button type="button" className={buttonVariants({ size: "auto" })} onClick={() => exportSelection("print")}><Printer aria-hidden="true" />พิมพ์ / PDF</button>
        </> : <p className={styles.selectionEmpty}>เลือกอย่างน้อย 1 โครงการ จึงจะส่งออกได้</p>}
      </div>
    </dialog>
    {printReport && createPortal(<main className={`${paper.printReport} ${paper.selectionPrint}`}>
      <h1>{title}</h1>
      <p>หน่วยบาท{printReport.periodLabel && ` · รับและคืนเงิน ${printReport.periodLabel}`}
        {printReport.rows.some(row => row.hasUnknownBalance || row.amounts.value === null) && " · รวมเฉพาะยอดที่ระบุได้"}
        {printReport.hasCost && printReport.isExVat && " · เงินรับหักต้นทุนถอด VAT 7% จากเงินรับแล้ว ยอดอื่นเป็นยอดเต็ม"}</p>
      <ProjectTable report={printReport} rows={printReport.rows} />
    </main>, document.body)}
  </>;
}
