import { Link } from "react-router-dom";
import { ArrowRight, FilePlus2, History, Lock, Phone, Search } from "lucide-react";
import { ALL_HELPLINES } from "@/lib/utils/publicTracking";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { PageCard } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";

const HOME_HELPLINES = [
  ALL_HELPLINES.emergency,
  ALL_HELPLINES.antiRagging,
  ALL_HELPLINES.women,
  ALL_HELPLINES.cyber,
  ALL_HELPLINES.mentalHealth,
];

export default function HomePage() {
  const { lang, t } = useLanguage();

  return (
    <div className="max-w-3xl mx-auto space-y-6 py-2 sm:py-6">
      <section className="space-y-4">
        <div className="space-y-2">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            {t.home.title}
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl leading-relaxed">
            {t.home.subtitle}
          </p>
        </div>

        <Button asChild size="lg" className="w-full sm:w-auto min-h-[52px] px-7 text-base">
          <Link to="/report">
            <FilePlus2 className="h-5 w-5" />
            {t.home.fileCta}
            <ArrowRight className="h-4 w-4 ml-1" />
          </Link>
        </Button>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Link
          to="/track"
          className="group rounded-2xl border border-border bg-card hover:border-primary/45 p-5 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-beige border border-border flex items-center justify-center text-primary shrink-0">
              <Search className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                {t.home.trackCta}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{t.home.trackHint}</p>
            </div>
          </div>
        </Link>

        <Link
          to="/history"
          className="group rounded-2xl border border-border bg-card hover:border-primary/45 p-5 transition-colors flex flex-col justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-beige border border-border flex items-center justify-center text-primary shrink-0">
              <History className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                {t.home.myComplaintsCta}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t.home.myComplaintsHint}
              </p>
            </div>
          </div>
        </Link>
      </section>

      <PageCard className="p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-foreground">{t.home.emergencyHeading}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t.home.emergencyNote}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {HOME_HELPLINES.map((line) => (
            <a
              key={line.number}
              href={`tel:${line.number.replace(/[^0-9+]/g, "")}`}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors min-h-[54px] ${
                line.number === "112"
                  ? "sm:col-span-2 border-destructive/40 bg-destructive/10 hover:bg-destructive/15"
                  : "border-border bg-muted/25 hover:bg-muted/60"
              }`}
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground truncate">
                  {lang === "hi" ? line.nameHi : line.nameEn}
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {lang === "hi" ? line.noteHi : line.noteEn}
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-sm font-bold shrink-0 ${
                  line.number === "112" ? "text-destructive" : "text-primary"
                }`}
              >
                <Phone className="h-4 w-4" />
                {line.number}
              </span>
            </a>
          ))}
        </div>
      </PageCard>

      <p className="text-xs text-muted-foreground flex items-center gap-2 px-1">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        <span>{t.home.privacyNote}</span>
      </p>
    </div>
  );
}
