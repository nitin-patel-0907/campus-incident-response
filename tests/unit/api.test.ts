// @vitest-environment node
import type { Server } from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../server/index";

describe("Express API security & contract tests", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = await createApp({ enableStaticOrVite: false });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it("GET /health returns minimal status and timestamp only", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["status", "timestamp"]);
    expect(body.status).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
  });

  it("POST /api/v1/ai/classify-incident rejects short text and falls back safely for emergencies", async () => {
    const shortRes = await fetch(`${baseUrl}/api/v1/ai/classify-incident`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportText: "hi" }),
    });
    expect(shortRes.status).toBe(400);

    const emergencyRes = await fetch(`${baseUrl}/api/v1/ai/classify-incident`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportText: "There is a fire and smoke inside Science Hall" }),
    });
    expect(emergencyRes.status).toBe(200);
    const data = (await emergencyRes.json()) as { severity: string; isSpam: boolean };
    expect(["high", "critical"]).toContain(data.severity);
    expect(data.isSpam).toBe(false);
  });

  it("POST /api/v1/ai/analyze-image rejects spoofed non-image magic bytes", async () => {
    const formData = new FormData();
    formData.append(
      "file",
      new Blob(["<svg xmlns='http://www.w3.org/2000/svg'></svg>"], { type: "image/jpeg" }),
      "fake.jpg"
    );

    const res = await fetch(`${baseUrl}/api/v1/ai/analyze-image`, {
      method: "POST",
      body: formData,
    });
    expect(res.status).toBe(400);
  });

  it("does not echo disallowed CORS origins and hides x-powered-by", async () => {
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Origin: "https://untrusted.example.com" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
