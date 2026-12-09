import type { Metadata } from "next";

export const metadata: Metadata = { title: "ไม่พบหน้านี้", robots: { index: false, follow: false } };

// Unmatched URLs for both root layouts; it skips layouts, so it carries no site CSS.
export default function GlobalNotFound() {
  return (
    <html lang="th">
      <body style={{ fontFamily: "sans-serif", padding: "48px 24px", textAlign: "center" }}>
        <h1>ไม่พบหน้านี้</h1>
        <p>ลิงก์อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายแล้ว</p>
      </body>
    </html>
  );
}
