import { PhoneCall, AlertTriangle } from "lucide-react";

const EMERGENCY_PHONE =
  (import.meta.env.VITE_EMERGENCY_PHONE as string | undefined)?.trim() || "112";
const CAMPUS_SECURITY_PHONE = (
  import.meta.env.VITE_CAMPUS_SECURITY_PHONE as string | undefined
)?.trim();

function sanitizeTelHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+*#]/g, "")}`;
}

interface EmergencyBarProps {
  variant?: "global" | "high-severity";
  className?: string;
}

export function EmergencyBar({ variant = "global", className = "" }: EmergencyBarProps) {
  if (variant === "high-severity") {
    return (
      <div
        role="alert"
        className={`rounded-xl border-2 border-[#A6322B]/55 bg-[#A6322B]/12 dark:bg-[#A6322B]/20 p-4 space-y-3 ${className}`}
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 text-[#8F2822] dark:text-[#F09A94] shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="font-bold text-[#8F2822] dark:text-[#F09A94]">
              Submitting this form does not dispatch emergency responders
            </div>
            <p className="text-foreground/90 leading-relaxed">
              This report was saved for review, not sent to live emergency dispatch. If anyone is in immediate danger, hurt, or witnessing a fire, weapon, or medical emergency, call for help right now.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={sanitizeTelHref(EMERGENCY_PHONE)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#A6322B] text-white text-sm font-semibold hover:bg-[#8F2822] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#A6322B]"
          >
            <PhoneCall className="h-4 w-4 shrink-0" />
            Call Emergency ({EMERGENCY_PHONE})
          </a>
          {CAMPUS_SECURITY_PHONE && (
            <a
              href={sanitizeTelHref(CAMPUS_SECURITY_PHONE)}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg border border-[#A6322B]/40 bg-card text-[#8F2822] dark:text-[#F09A94] text-sm font-semibold hover:bg-[#A6322B]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#A6322B]"
            >
              <PhoneCall className="h-4 w-4 shrink-0" />
              Call Campus Security ({CAMPUS_SECURITY_PHONE})
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Emergency phone numbers"
      className={`border-b border-[#A6322B]/30 bg-[#A6322B]/10 dark:bg-[#A6322B]/18 px-3 sm:px-6 lg:px-8 py-1.5 ${className}`}
    >
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[#7A201B] dark:text-[#F5B0AB]">
          In immediate danger? Call directly — online reports do not dispatch responders.
        </span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={sanitizeTelHref(EMERGENCY_PHONE)}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-md bg-[#A6322B] text-white font-semibold hover:bg-[#8F2822] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A6322B]"
          >
            <PhoneCall className="h-3.5 w-3.5 shrink-0" />
            Call {EMERGENCY_PHONE}
          </a>
          {CAMPUS_SECURITY_PHONE && (
            <a
              href={sanitizeTelHref(CAMPUS_SECURITY_PHONE)}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-md border border-[#A6322B]/40 bg-card text-[#7A201B] dark:text-[#F5B0AB] font-semibold hover:bg-[#A6322B]/10 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A6322B]"
            >
              <PhoneCall className="h-3.5 w-3.5 shrink-0" />
              Campus Security: {CAMPUS_SECURITY_PHONE}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
