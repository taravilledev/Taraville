import type { SummaryData } from "./task-link";
import { QuotationSection } from "./quotation-section";
import { ContractSection } from "./contract-section";
import type { TaskData } from "./tasks/task-data";

export function BkpAgreementSection({ data, tab, contractTemplate, isExecutive }: { data: SummaryData; tab: "quotation" | "contract"; contractTemplate?: TaskData["contractTemplate"]; isExecutive?: boolean }) {
  const { finance, agreement } = data;
  if (!finance || !agreement) return null;
  return <>
    {tab === "quotation" && <QuotationSection data={data} />}
    {tab === "contract" && <ContractSection data={data} contractTemplate={contractTemplate} isExecutive={isExecutive} />}
  </>;
}
