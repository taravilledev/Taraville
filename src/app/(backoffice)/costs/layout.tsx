/** `modal` holds a payment opened from the list (`@modal/(.)payments/[id]`); a direct link or a reload shows the full page instead. */
export default function CostsLayout({ children, modal }: LayoutProps<"/costs">) {
  return <>{children}{modal}</>;
}
