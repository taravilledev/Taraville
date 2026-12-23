/** Site name first, because that is what people call it; the code tells two sites with one name apart. */
export const projectName = (project: { code: string; site_name: string | null }) => project.site_name ? `${project.site_name} (${project.code})` : project.code;
