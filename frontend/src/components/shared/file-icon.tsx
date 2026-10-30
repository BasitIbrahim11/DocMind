import { FileText, Image as ImageIcon } from "lucide-react";
import { kindOf } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE = { PDF: "bg-red-500/12 text-red-500", Image: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400", TIFF: "bg-violet-500/12 text-violet-500", Other: "bg-slate-500/12 text-slate-500" };

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const k = kindOf(name);
  return (
    <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[10px] font-extrabold", TONE[k], className)}>
      {k === "PDF" ? "PDF" : k === "TIFF" ? "TIFF" : k === "Image" ? <ImageIcon className="h-[18px] w-[18px]" /> : <FileText className="h-[18px] w-[18px]" />}
    </span>
  );
}
