type Template = { contractor_name?: string };

/** The first company-level prerequisite (set by an executive) still missing before a BKP contract can be drafted and locked. */
export function missingContractPrerequisite(template: Template | undefined) {
  if (!template) return null;
  return template.contractor_name ? null : "issuer_configuration_required";
}
