import { ContactActions } from "./contact-actions";

// No published House Model (ADR 0081 §13).
export function EmptyModels() {
  return (
    <div className="empty-results">
      <p>กำลังอัปเดตแบบบ้าน</p>
      <p>สนใจสร้างบ้านหรืออยากดูแบบ ติดต่อเราได้เลย</p>
      <ContactActions />
    </div>
  );
}
