import * as React from "react";
import { cn } from "@/lib/utils/cn";

export function Badge({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap shrink-0",
        className
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
