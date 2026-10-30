import * as React from "react";
import * as M from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const DropdownMenu = M.Root;
const DropdownMenuTrigger = M.Trigger;
const DropdownMenuGroup = M.Group;
const DropdownMenuContent = React.forwardRef<React.ElementRef<typeof M.Content>, React.ComponentPropsWithoutRef<typeof M.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => (
    <M.Portal>
      <M.Content ref={ref} sideOffset={sideOffset} className={cn(
        "z-50 min-w-[11rem] overflow-hidden rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-pop data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95", className)} {...props} />
    </M.Portal>
  ),
);
DropdownMenuContent.displayName = "DropdownMenuContent";
const DropdownMenuItem = React.forwardRef<React.ElementRef<typeof M.Item>, React.ComponentPropsWithoutRef<typeof M.Item> & { destructive?: boolean }>(
  ({ className, destructive, ...props }, ref) => (
    <M.Item ref={ref} className={cn(
      "relative flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium outline-none transition-colors focus:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground",
      destructive && "text-destructive focus:bg-destructive-soft [&_svg]:text-destructive", className)} {...props} />
  ),
);
DropdownMenuItem.displayName = "DropdownMenuItem";
const DropdownMenuRadioGroup = M.RadioGroup;
const DropdownMenuRadioItem = React.forwardRef<React.ElementRef<typeof M.RadioItem>, React.ComponentPropsWithoutRef<typeof M.RadioItem>>(
  ({ className, children, ...props }, ref) => (
    <M.RadioItem ref={ref} className={cn("relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-2.5 text-sm font-medium outline-none focus:bg-accent", className)} {...props}>
      <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center"><M.ItemIndicator><Check className="h-4 w-4 text-primary" /></M.ItemIndicator></span>
      {children}
    </M.RadioItem>
  ),
);
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";
const DropdownMenuLabel = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof M.Label>) => (
  <M.Label className={cn("px-2.5 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground", className)} {...p} />
);
const DropdownMenuSeparator = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof M.Separator>) => <M.Separator className={cn("-mx-1 my-1.5 h-px bg-border", className)} {...p} />;
export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem };
