// Utility class sets for the document library (was document-library.module.css).
export const filters = "grid grid-cols-[2fr_1fr] gap-3 max-[640px]:grid-cols-1"
export const history = "[&_summary]:min-h-(--tap-min) [&_summary]:cursor-pointer [&_summary]:py-3 [&_summary]:text-sm [&_summary]:text-muted-foreground"
export const dialog =
  "m-auto h-[calc(100dvh-32px)] max-h-none w-[min(1040px,calc(100vw-32px))] max-w-none rounded-lg border bg-card p-0 text-foreground backdrop:bg-backdrop " +
  "open:flex open:flex-col max-[640px]:h-[calc(100dvh-16px)] max-[640px]:w-[calc(100vw-16px)]"
export const previewHeader =
  "flex items-center justify-between gap-3 border-b p-4 max-[640px]:items-start [&_h2]:text-md [&_h2]:[overflow-wrap:anywhere] [&_p]:text-sm [&_p]:text-muted-foreground " +
  "[&_button]:min-h-11 [&_button]:shrink-0"
export const previewActions = "flex flex-wrap justify-end gap-2"
export const frame = "min-h-0 w-full flex-1 border-0 bg-accent"
