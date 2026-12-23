import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface SessionStatusBannerProps {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}

export function SessionStatusBanner({
  message,
  retrying,
  onRetry,
}: SessionStatusBannerProps) {
  return (
    <div className="border-b border-warning/30 bg-warning/8 px-4 sm:px-6 lg:px-8 py-2">
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-foreground">
        <div className="flex items-center gap-2 min-w-0">
          <AlertCircle className="h-3.5 w-3.5 text-[#8C5B12] dark:text-[#F2C882] shrink-0" />
          <span className="truncate">{message}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={retrying}
          onClick={onRetry}
          className="h-7 px-2.5 text-[11px] shrink-0"
        >
          {retrying ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          {retrying ? "Retrying..." : "Retry Session"}
        </Button>
      </div>
    </div>
  );
}
