"use client";
import { absUrl } from "./utils";

/** Vercel functions accept bodies up to 4.5 MB, so files are kept under 4 MB (photos are shrunk first). */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 6;
export const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/gif,application/pdf,video/mp4,video/quicktime";

async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_200_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Shrinks photos and rejects what can't be stored. */
export async function prepareFiles(list: Iterable<File>, already = 0): Promise<{ files: File[]; rejected: string[] }> {
  const files: File[] = [];
  const rejected: string[] = [];
  for (const raw of list) {
    if (already + files.length >= MAX_FILES) { rejected.push(`${raw.name}: up to ${MAX_FILES} files per ticket`); continue; }
    if (!ACCEPT.split(",").includes(raw.type)) { rejected.push(`${raw.name}: use a photo, PDF or MP4/MOV video`); continue; }
    const f = await shrink(raw);
    if (f.size > MAX_FILE_BYTES) { rejected.push(`${raw.name}: larger than 4 MB`); continue; }
    files.push(f);
  }
  return { files, rejected };
}

/** Uploads after the ticket exists. The ticket stands even when a file fails; failures are returned. */
export async function uploadAttachments(ticketId: string, files: File[]): Promise<{ links: string[]; failed: string[] }> {
  const links: string[] = [];
  const failed: string[] = [];
  for (const f of files) {
    try {
      const body = new FormData();
      body.append("file", f, f.name);
      const res = await fetch(absUrl(`/api/tickets/${encodeURIComponent(ticketId)}/attachments`), { method: "POST", body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Upload failed (${res.status})`);
      links.push(j.link as string);
    } catch (e) {
      failed.push(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`);
    }
  }
  return { links, failed };
}
