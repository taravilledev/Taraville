import styles from "./contract-paper.module.css";
import { Plus } from "lucide-react";
import { RemoveButton } from "@/components/ui/icon-button";

export function ContractClauses({ clauses, onChange, label = "ข้อสัญญาที่", start = 1 }: { clauses: string[]; onChange: (value: string[]) => void; label?: string; start?: number }) {
  return <div className={styles.pages}>
    {clauses.map((clause, index) => <div key={index}><label>{label} {index + start}<textarea maxLength={3000} value={clause}
      onChange={event => onChange(clauses.map((value, position) => index === position ? event.target.value : value))} /></label>
      <RemoveButton label={`นำ${label} ${index + start} ออก`} onClick={() => onChange(clauses.filter((_, position) => index !== position))} /></div>)}
    <button type="button" className={styles.textButton} disabled={clauses.length >= 50} onClick={() => onChange([...clauses, ""])}><Plus aria-hidden="true" />เพิ่มข้อสัญญา</button>
    {clauses.length >= 50 && <span className="text-sm text-muted-foreground">ครบ 50 ข้อแล้ว</span>}
  </div>;
}
