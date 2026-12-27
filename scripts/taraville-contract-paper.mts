// Shared by the checks that sign a Taraville sale contract over the API: signing stores the paper that was printed (ADR 0101), so print first.
// Blank plot values leave the plot as it is, so its version is not read.
export const printedPaper = () => ({ p_unit_version: 1, p_input: { print: true, customer: {}, plot: { deed_no: "", land_area: "", house_no: "", moo: "" },
  form: { contract_date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()) } } });
