import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { FirebaseProvider } from "@/features/auth/FirebaseProvider";
import { LanguageProvider } from "@/lib/i18n/LanguageProvider";
import App from "@/app/App";
import "@/index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <LanguageProvider>
        <FirebaseProvider>
          <QueryClientProvider client={queryClient}>
            <App />
            <Toaster
              position="top-right"
              closeButton
              toastOptions={{
                className:
                  "!bg-card !text-foreground !border !border-border !shadow-elevated !font-sans",
              }}
            />
          </QueryClientProvider>
        </FirebaseProvider>
      </LanguageProvider>
    </ThemeProvider>
  </ErrorBoundary>
);
