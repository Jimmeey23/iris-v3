"use client";

import * as React from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ACCEPT, prepareFiles } from "@/lib/iris/attachments";

/** Opens the file chooser; `onFiles` gets the full new list, already shrunk and checked. */
export function useFilePicker(files: File[], onFiles: (files: File[]) => void) {
  const ref = React.useRef<HTMLInputElement>(null);
  const add = async (list: FileList | File[] | null) => {
    if (!list?.length) return;
    const r = await prepareFiles(Array.from(list), files.length);
    r.rejected.forEach((m) => toast.error(m));
    if (r.files.length) onFiles([...files, ...r.files]);
  };
  const input = (
    <input
      ref={ref}
      type="file"
      multiple
      accept={ACCEPT}
      className="hidden"
      aria-hidden
      tabIndex={-1}
      onChange={(e) => {
        void add(e.target.files);
        e.target.value = "";
      }}
    />
  );
  return { input, open: () => ref.current?.click(), add };
}

export function FileChips({ files, onRemove, className }: { files: File[]; onRemove: (index: number) => void; className?: string }) {
  if (!files.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {files.map((f, i) => (
        <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-md border border-border bg-muted/40 text-[11px] max-w-[220px]">
          <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
          <span className="truncate" title={f.name}>{f.name}</span>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(i)} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** Form field: a button plus the chosen files. */
export function AttachmentField({ files, onFiles }: { files: File[]; onFiles: (files: File[]) => void }) {
  const pick = useFilePicker(files, onFiles);
  return (
    <div className="space-y-2">
      {pick.input}
      <button
        type="button"
        onClick={pick.open}
        className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border text-[12px] text-muted-foreground hover:text-foreground hover:border-primary/50"
      >
        <Paperclip className="w-3.5 h-3.5" />Add photo, PDF or video
      </button>
      <FileChips files={files} onRemove={(i) => onFiles(files.filter((_, x) => x !== i))} />
    </div>
  );
}
