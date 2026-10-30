import type { LucideIcon } from "lucide-react";
import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon = FileText, title, text, children, className }: { icon?: LucideIcon; title: string; text?: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-6 py-12 text-center", className)}>
      <div className="mb-1 grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon className="h-6 w-6" /></div>
      <h3 className="text-base font-bold">{title}</h3>
      {text && <p className="max-w-md text-sm text-muted-foreground">{text}</p>}
      {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export const Spinner = ({ label }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-3 p-10 text-sm text-muted-foreground">
    <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />{label}
  </div>
);

export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4 w-full", className)} />;
