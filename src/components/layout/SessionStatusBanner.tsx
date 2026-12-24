import { AlertCircle, Loader2, PhoneCall, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

const EMERGENCY_PHONE =
  (import.meta.env.VITE_EMERGENCY_PHONE as string | undefined)?.trim() || "112";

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
    <div
      role="status"
      className="border-b border-warning/30 bg-warning/8 px-4 sm:px-6 lg:px-8 py-2"
    >
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-foreground">
        <div className="flex items-center gap-2 min-w-0">
          <AlertCircle className="h-3.5 w-3.5 text-[#8C5B12] dark:text-[#F2C882] shrink-0" />
          <span className="min-w-0 break-words">{message}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={`tel:${EMERGENCY_PHONE.replace(/[^0-9+*#]/g, "")}`}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#A6322B]/40 bg-card text-[#8F2822] dark:text-[#F09A94] text-[11px] font-semibold hover:bg-[#A6322B]/10 transition-colors"
          >
            <PhoneCall className="h-3 w-3 shrink-0" />
            Call {EMERGENCY_PHONE}
          </a>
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
            {retrying ? "Retrying..." : "Retry"}
          </Button>
        </div>
      </div>
    </div>
  );
}
