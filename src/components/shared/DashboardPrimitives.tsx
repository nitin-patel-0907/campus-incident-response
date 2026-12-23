import React from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function ChartTooltip({
  active,
  payload,
  label,
  valuePrefix,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: string | number; color?: string }>;
  label?: string | number;
  valuePrefix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="bg-card border border-border rounded-lg px-3.5 py-2.5 shadow-elevated text-xs">
      {label !== undefined && label !== "" && (
        <p className="text-foreground font-semibold mb-1.5">{label}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, index) => (
          <p key={index} className="text-foreground flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-muted-foreground">
              {entry.color && (
                <span
                  className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
              )}
              {valuePrefix || entry.name}
            </span>
            <span className="font-semibold tabular-nums text-foreground">{entry.value}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function ChartLegend({
  payload,
}: {
  payload?: Array<{ value?: string; color?: string }>;
}) {
  if (!payload || payload.length === 0) return null;

  return (
    <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs mt-2">
      {payload.map((entry, index) => (
        <div key={index} className="flex items-center gap-2">
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-muted-foreground font-medium">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export function StatusBadge({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return <Badge className={className}>{label}</Badge>;
}

export function PageCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <Card className={className}>{children}</Card>;
}

export function DashboardSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-60" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-36 rounded-lg" />
      </div>
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
          cards === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4"
        }`}
      >
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-16 w-full rounded-xl" />
      <Card className="p-4 space-y-3">
        <Skeleton className="h-8 w-full" />
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </Card>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <PageCard className="p-8 text-center">
      <p className="text-destructive font-semibold mb-1.5">Unable to load data</p>
      <p className="text-sm text-muted-foreground mb-5 max-w-md mx-auto">{message}</p>
      {onRetry && (
        <Button type="button" onClick={onRetry}>
          Try Again
        </Button>
      )}
    </PageCard>
  );
}
