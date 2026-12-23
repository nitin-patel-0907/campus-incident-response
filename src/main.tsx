import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { FirebaseProvider } from "@/components/FirebaseProvider";
import App from "./App";
import "./index.css";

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
    </ThemeProvider>
  </ErrorBoundary>
);
