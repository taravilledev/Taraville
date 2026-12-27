"use client"

import * as React from "react"
import { CheckIcon, ChevronsUpDownIcon, PlusIcon, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

/** `detail` is a second line; `code` is a short reference at the end of the row and of the closed field. */
type ComboboxOption = { id: string; label: string; detail?: string; code?: string; search?: string }

const words = (option: ComboboxOption) => [option.label, option.detail ?? "", option.code ?? "", option.search ?? ""]
/** Every typed word must appear as typed. cmdk's own fuzzy match also reads the option's uuid, so a number would match almost anything. */
const matches = (search: string, keywords: string[]) => {
  const text = keywords.join(" ").toLowerCase()
  return search.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

// Searchable single select on Popover + Command (ADR 0031; the registry's Combobox is Base UI, we use Radix + cmdk).
// A visually hidden input carries `name`/`required` so it submits with Server Action forms and gets native validation.
function Combobox({
  options,
  value,
  defaultValue = "",
  onValueChange,
  placeholder,
  searchPlaceholder = "ค้นหา",
  emptyText = "ไม่พบรายการ",
  name,
  required = false,
  disabled = false,
  onCreate,
  createLabel,
  id,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "value" | "defaultValue" | "onChange"> & {
  options: ComboboxOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (id: string) => void
  placeholder: string
  searchPlaceholder?: string
  emptyText?: string
  name?: string
  required?: boolean
  /** Adds a last row, `createLabel` plus the typed text, for an option the list does not have. */
  onCreate?: (search: string) => void
  createLabel?: string
}) {
  const trigger = React.useRef<HTMLButtonElement>(null)
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState("")
  // Inside a modal <dialog> the list must be its child: the rest of the page is inert and sits under it.
  const [container, setContainer] = React.useState<HTMLElement | null>(null)
  const [inner, setInner] = React.useState(defaultValue)
  const current = value ?? inner
  const selected = options.find(option => option.id === current)
  const canClear = Boolean(current) && !required && !disabled

  const found = options.filter(option => matches(search, words(option))).length

  function change(next: boolean) {
    setContainer(trigger.current?.closest("dialog") ?? null)
    setSearch("")
    setOpen(next)
  }

  function select(next: string) {
    setInner(next)
    onValueChange?.(next)
    setOpen(false)
  }

  return (
    <div data-slot="combobox" className={cn("relative", className)}>
      <input
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        required={required}
        disabled={disabled}
        value={current}
        onChange={() => {}}
        className="pointer-events-none absolute inset-0 opacity-0"
      />
      <Popover open={open} onOpenChange={change}>
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="w-full justify-between border-input px-3 font-normal"
            {...props}
          >
            <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected?.label ?? placeholder}</span>
            {selected?.code && <span className="ml-auto text-xs text-foreground/75 tabular-nums">{selected.code}</span>}
            {/* The margin holds the clear button, which lies over the trigger. */}
            <ChevronsUpDownIcon className={cn("opacity-50", canClear && "ml-(--tap-min)")} aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent container={container} align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command filter={(_, text, keywords) => (matches(text, keywords ?? []) ? 1 : 0)}>
            <CommandInput className="focus-visible:-outline-offset-2" placeholder={searchPlaceholder} value={search} onValueChange={setSearch} />
            {onCreate && <p className="m-0 px-3 pt-2 text-xs text-foreground/75" aria-live="polite">{search.trim() ? `พบ ${found} จาก ${options.length} รายการ` : `${options.length} รายการ`}</p>}
            <CommandList>
              <CommandEmpty>{emptyText}</CommandEmpty>
              <CommandGroup>
                {options.map(option => (
                  <CommandItem
                    key={option.id}
                    value={option.id}
                    keywords={words(option)}
                    onSelect={() => select(option.id)}
                  >
                    <CheckIcon className={cn(option.id === current ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                    <span className="flex flex-col">
                      <strong className="font-medium">{option.label}</strong>
                      {option.detail && <span className="text-sm text-muted-foreground">{option.detail}</span>}
                    </span>
                    {option.code && <span className="ml-auto text-xs tabular-nums">{option.code}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
          {onCreate && (
            <button
              type="button"
              className="flex min-h-(--control-h) w-full cursor-pointer items-center gap-2 border-t px-3 py-2 text-left text-sm font-semibold text-primary hover:bg-accent"
              onClick={() => { setOpen(false); onCreate(search.trim()) }}
            >
              <PlusIcon className="size-4 shrink-0" aria-hidden="true" />
              {createLabel}{search.trim() && ` “${search.trim()}”`}
            </button>
          )}
        </PopoverContent>
      </Popover>
      {canClear && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="ล้างตัวเลือก"
          className="absolute top-1/2 right-8 -translate-y-1/2"
          onClick={() => {
            trigger.current?.focus()
            select("")
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

export { Combobox, type ComboboxOption }
