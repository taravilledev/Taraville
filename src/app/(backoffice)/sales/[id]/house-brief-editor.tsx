"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";

export function HouseBriefEditor({ label, summary, children }: {
  label: string;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isEditing) content.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }, [isEditing]);

  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="house-brief">ความต้องการบ้าน</h2>
      <button ref={toggle} type="button" className={buttonVariants({ variant: "outline", size: "auto" })} aria-expanded={isEditing}
        aria-controls="house-brief-content" onClick={() => {
          if (content.current?.querySelector("fieldset:disabled")) return;
          if (isEditing) toggle.current?.focus();
          setIsEditing(!isEditing);
        }}>
        {isEditing ? "ยกเลิก" : label}
      </button>
    </div>
    <div id="house-brief-content" ref={content}>{isEditing ? children : summary}</div>
  </>;
}
