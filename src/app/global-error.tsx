"use client";

// Serves both root layouts, so it imports no site or Tailwind CSS (a stylesheet here is preloaded on every page).
// Never prints error.message: no digest either, because this file is shared by the public site.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return <html lang="th"><body style={{ fontFamily: "sans-serif", padding: "48px 24px", textAlign: "center" }}>
    <title>เปิดหน้านี้ไม่สำเร็จ</title>
    <h1>เปิดหน้านี้ไม่สำเร็จ</h1>
    <p>กรุณาลองใหม่อีกครั้ง</p>
    <button onClick={retry} style={{ padding: "10px 20px" }}>ลองใหม่</button>
  </body></html>;
}
