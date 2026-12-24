/** `modal` holds a payment or a purchase bill opened from the list (`@modal`); a direct link or a reload shows the full page instead. */
export default function CostsLayout({ children, modal }: LayoutProps<"/costs">) {
  return <>{children}{modal}</>;
}
