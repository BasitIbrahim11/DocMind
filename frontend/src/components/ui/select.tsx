import * as React from "react";
import * as S from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const Select = S.Root;
const SelectGroup = S.Group;
const SelectValue = S.Value;
const SelectTrigger = React.forwardRef<React.ElementRef<typeof S.Trigger>, React.ComponentPropsWithoutRef<typeof S.Trigger>>(
  ({ className, children, ...props }, ref) => (
    <S.Trigger ref={ref} className={cn(
      "flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-sm shadow-sm transition-colors data-[placeholder]:text-muted-foreground hover:border-primary/50 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 [&>span]:truncate", className)} {...props}>
      {children}
      <S.Icon asChild><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /></S.Icon>
    </S.Trigger>
  ),
);
SelectTrigger.displayName = "SelectTrigger";
const SelectContent = React.forwardRef<React.ElementRef<typeof S.Content>, React.ComponentPropsWithoutRef<typeof S.Content>>(
  ({ className, children, position = "popper", ...props }, ref) => (
    <S.Portal>
      <S.Content ref={ref} position={position} className={cn(
        "relative z-50 max-h-80 min-w-[8rem] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-pop data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
        position === "popper" && "data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1", className)} {...props}>
        <S.Viewport className={cn("p-1.5", position === "popper" && "w-full min-w-[var(--radix-select-trigger-width)]")}>{children}</S.Viewport>
      </S.Content>
    </S.Portal>
  ),
);
SelectContent.displayName = "SelectContent";
const SelectItem = React.forwardRef<React.ElementRef<typeof S.Item>, React.ComponentPropsWithoutRef<typeof S.Item>>(
  ({ className, children, ...props }, ref) => (
    <S.Item ref={ref} className={cn("relative flex w-full cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-2.5 text-sm font-medium outline-none focus:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50", className)} {...props}>
      <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center"><S.ItemIndicator><Check className="h-4 w-4 text-primary" /></S.ItemIndicator></span>
      <S.ItemText>{children}</S.ItemText>
    </S.Item>
  ),
);
SelectItem.displayName = "SelectItem";
const SelectLabel = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof S.Label>) => <S.Label className={cn("px-2.5 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground", className)} {...p} />;
export { Select, SelectGroup, SelectValue, SelectTrigger, SelectContent, SelectItem, SelectLabel };
