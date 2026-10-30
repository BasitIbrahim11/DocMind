import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;
const TooltipContent = React.forwardRef<React.ElementRef<typeof TooltipPrimitive.Content>, React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => (
    <TooltipPrimitive.Content ref={ref} sideOffset={sideOffset} className={cn(
      "z-50 overflow-hidden rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-pop animate-in fade-in-0 zoom-in-95", className)} {...props} />
  ),
);
TooltipContent.displayName = "TooltipContent";

/** Convenience: <Hint label="…"><button/></Hint> */
const Hint = ({ label, children, side }: { label: string; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) => (
  <Tooltip delayDuration={250}><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side={side}>{label}</TooltipContent></Tooltip>
);
export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, Hint };
