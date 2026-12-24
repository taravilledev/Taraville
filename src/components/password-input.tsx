"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

export function PasswordInput(props: Omit<ComponentProps<"input">, "type">) {
  const [isShown, setIsShown] = useState(false);
  const label = isShown ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน";
  return <span className="relative flex">
    <Input {...props} type={isShown ? "text" : "password"} className="pr-(--control-h)" />
    <button type="button" aria-label={label} title={label} aria-controls={props.id} onClick={() => setIsShown(value => !value)}
      className="absolute inset-y-0 right-0 grid w-(--control-h) cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-primary">
      {isShown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  </span>;
}
