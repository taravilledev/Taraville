"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { documentGroups, type LibraryDocument } from "@/lib/sales/document-library";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import * as styles from "./document-library-styles";
import { Status } from "@/components/status";
import { WorkCard, WorkTable } from "@/components/work-card";
import { buttonVariants } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/icon-button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { Printer } from "lucide-react";

/** Every paper of a project, with a preview that can be printed. */
export function DocumentLibrary({ documents }: { documents: LibraryDocument[] }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<LibraryDocument | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => { if (selected) dialog.current?.showModal(); }, [selected]);
  const search = query.trim().toLocaleLowerCase();
  const matches = documents.filter(doc => (!group || doc.group === group) && `${doc.title} ${doc.number ?? ""} ${doc.status} ${doc.note}`.toLocaleLowerCase().includes(search));
  const current = matches.filter(doc => !doc.history), history = matches.filter(doc => doc.history);
  const table = (rows: LibraryDocument[], label: string) => <WorkTable label={label} head={<><th scope="col">เอกสาร</th><th scope="col">วันที่</th><th scope="col" data-amount>ยอด</th><th scope="col">สถานะ</th><th scope="col"><span className="sr-only">เปิด</span></th></>}>
    {rows.map(doc => <tr key={doc.id}>
      <th scope="row"><strong className="font-semibold">{doc.title}{doc.revision != null && doc.group === "quotation" ? ` ฉบับที่ ${doc.revision}` : ""}</strong>
        <span className="block text-xs text-muted-foreground">{doc.number ?? "ยังไม่ออกเลข"}{doc.note && ` · ${doc.note}`}</span></th>
      <td className="whitespace-nowrap">{doc.date ? formatDate(doc.date) : <span className="text-muted-foreground">ยังไม่มีวันที่</span>}</td>
      <td data-amount className="font-semibold">{doc.amount == null ? <>–<span className="sr-only"> ไม่มียอดในรายการนี้</span></> : formatMoney(doc.amount)}</td>
      <td><Status tone={doc.tone}>{doc.status}</Status></td>
      <td className="text-end!"><button type="button" className={buttonVariants({ variant: "link", size: "sm" })} aria-haspopup="dialog" aria-label={`เปิดอ่าน ${doc.title} ${doc.number ?? "ร่าง"}`} onClick={() => setSelected(doc)}>เปิดอ่าน</button></td>
    </tr>)}</WorkTable>;
  return <><WorkCard id="contract" title="เอกสารทั้งหมด" note={documents.length ? `${documents.length} ฉบับ เรียงจากใหม่ไปเก่า` : undefined}>
    {!documents.length && <p className="text-sm text-muted-foreground"><strong className="block text-foreground">ยังไม่มีเอกสารในโครงการนี้</strong>ใบแจ้งชำระ สัญญา และใบเสร็จที่ออกในโครงการนี้จะรวมอยู่ที่นี่เอง ไม่ต้องอัปโหลดเพิ่ม</p>}
    {documents.length > 0 && <>
      <div className={styles.filters}>
        <Field><FieldLabel htmlFor={`${id}-query`}>ค้นหาเอกสาร</FieldLabel><Input id={`${id}-query`} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="เลขที่ ประเภท หรือสถานะเอกสาร" /></Field>
        <Field><FieldLabel htmlFor={`${id}-group`}>ประเภทเอกสาร</FieldLabel><NativeSelect id={`${id}-group`} value={group} onChange={event => setGroup(event.target.value)}><option value="">ทุกประเภท</option>
          {Object.entries(documentGroups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</NativeSelect></Field>
      </div>
      <p role="status" className="text-sm text-muted-foreground">{matches.length ? `พบ ${matches.length} จาก ${documents.length} เอกสาร` : "ไม่พบเอกสารที่ตรงกับเงื่อนไข ลองเปลี่ยนคำค้นหาหรือประเภท"}</p>
      {current.length > 0 && table(current, "เอกสารทั้งหมด")}
      {history.length > 0 && <details key={`${search}-${group}`} open={!!search || undefined} className={styles.history}>
        <summary>ฉบับก่อนหน้าและฉบับที่ยกเลิก ({history.length})</summary>{table(history, "ฉบับก่อนหน้าและฉบับที่ยกเลิก")}</details>}
    </>}
  </WorkCard>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="document-preview-title" onClose={() => setSelected(null)}>
      {selected && <><header className={styles.previewHeader}><div><h2 id="document-preview-title">{selected.title} · {selected.number ?? "ยังไม่ออกเลข"}</h2><p>{selected.status}</p></div>
        <div className={styles.previewActions}>
          <button type="button" className={buttonVariants({ variant: "outline", size: "auto" })} onClick={() => frame.current?.contentWindow?.print()}><Printer aria-hidden="true" />พิมพ์ / บันทึก PDF</button>
          <Link className={cn(buttonVariants({ variant: "outline", size: "auto" }), "inline-flex min-h-11 items-center")} href={`/sales/documents/${selected.id}`} prefetch={false}>เปิดหน้าเอกสาร ›</Link>
          <CloseButton onClick={() => dialog.current?.close()} /></div></header>
        <iframe ref={frame} key={selected.id} title={`เนื้อหา ${selected.title} ${selected.number ?? "ร่าง"}`} src={`/sales/documents/${selected.id}?preview=1`} className={styles.frame} />
      </>}
    </dialog>
  </>;
}
