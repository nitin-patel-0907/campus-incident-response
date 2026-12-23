import fs from "fs";
import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import { componentTagger } from "lovable-tagger";

function loadLocalFirebaseDefines(mode: string): Record<string, string> {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const configPath = path.resolve(__dirname, "./firebase-applet-config.json");
  if (!fs.existsSync(configPath)) return {};

  try {
    const raw = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Record<string, string>;
    const mapping: Record<string, string | undefined> = {
      VITE_FIREBASE_API_KEY: env.VITE_FIREBASE_API_KEY || raw.apiKey,
      VITE_FIREBASE_PROJECT_ID: env.VITE_FIREBASE_PROJECT_ID || raw.projectId,
      VITE_FIREBASE_APP_ID: env.VITE_FIREBASE_APP_ID || raw.appId,
      VITE_FIREBASE_AUTH_DOMAIN: env.VITE_FIREBASE_AUTH_DOMAIN || raw.authDomain,
      VITE_FIREBASE_STORAGE_BUCKET: env.VITE_FIREBASE_STORAGE_BUCKET || raw.storageBucket,
      VITE_FIREBASE_MESSAGING_SENDER_ID:
        env.VITE_FIREBASE_MESSAGING_SENDER_ID || raw.messagingSenderId,
      VITE_FIREBASE_FIRESTORE_DATABASE_ID:
        env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || raw.firestoreDatabaseId,
      VITE_FIREBASE_OAUTH_CLIENT_ID: env.VITE_FIREBASE_OAUTH_CLIENT_ID || raw.oAuthClientId,
    };

    const defines: Record<string, string> = {};
    for (const [key, value] of Object.entries(mapping)) {
      if (!env[key] && value) {
        defines[`import.meta.env.${key}`] = JSON.stringify(value);
      }
    }
    return defines;
  } catch {
    return {};
  }
}

export default defineConfig(({ mode }) => ({
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  define: loadLocalFirebaseDefines(mode),
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) {
            return "vendor-firebase";
          }
          if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) {
            return "vendor-recharts";
          }
          if (id.includes("node_modules/@radix-ui")) {
            return "vendor-radix";
          }
          if (id.includes("node_modules/framer-motion")) {
            return "vendor-motion";
          }
        },
      },
    },
  },
}));
