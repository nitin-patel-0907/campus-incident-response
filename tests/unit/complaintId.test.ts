import {
  COMPLAINT_ID_RE,
  MAX_COMPLAINT_SEQUENCE,
  formatComplaintId,
  getIstYear,
  isValidCounterTransition,
  parseComplaintIdYear,
} from "@/lib/utils/complaintId";

interface CounterState {
  version: number;
  last: number | null;
  lastIncidentId: string | null;
}

/**
 * Simulates Firestore optimistic-concurrency transaction semantics on counters/{year}:
 * a transaction reads the current version, validates the transition, and retries if
 * another transaction committed first.
 */
class SimulatedCounterStore {
  private state: CounterState = { version: 0, last: null, lastIncidentId: null };
  private incidents = new Set<string>();

  read(): CounterState {
    return { ...this.state };
  }

  tryCommit(expectedVersion: number, year: string, nextLast: number, nextIncidentId: string): boolean {
    if (this.state.version !== expectedVersion) {
      return false;
    }
    if (
      !isValidCounterTransition({
        year,
        previousLast: this.state.last,
        nextLast,
        nextIncidentId,
      })
    ) {
      throw new Error("Counter rule rejected transition");
    }
    if (this.incidents.has(nextIncidentId)) {
      throw new Error("Complaint ID already exists");
    }
    this.state = {
      version: this.state.version + 1,
      last: nextLast,
      lastIncidentId: nextIncidentId,
    };
    this.incidents.add(nextIncidentId);
    return true;
  }

  async runTransaction(year: string, maxRetries = 5): Promise<string> {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const snapshot = this.read();
      // Yield to interleave concurrent callers before commit
      await Promise.resolve();
      const nextLast = (snapshot.last ?? 0) + 1;
      const nextIncidentId = formatComplaintId(year, nextLast);
      if (this.tryCommit(snapshot.version, year, nextLast, nextIncidentId)) {
        return nextIncidentId;
      }
    }
    throw new Error("Transaction contention exceeded retry limit");
  }

  get size(): number {
    return this.incidents.size;
  }
}

describe("Complaint ID & IST Counter Rules", () => {
  it("computes the calendar year in Asia/Kolkata across IST midnight rollover", () => {
    // 2026-12-31 23:59:59 IST
    expect(getIstYear(new Date("2026-12-31T18:29:59.000Z"))).toBe("2026");
    // 2027-01-01 00:00:00 IST
    expect(getIstYear(new Date("2026-12-31T18:30:00.000Z"))).toBe("2027");
  });

  it("formats CIR-YYYY-000001 IDs with strict 6-digit padding", () => {
    expect(formatComplaintId("2026", 1)).toBe("CIR-2026-000001");
    expect(formatComplaintId("2026", 42)).toBe("CIR-2026-000042");
    expect(formatComplaintId("2026", MAX_COMPLAINT_SEQUENCE)).toBe("CIR-2026-999999");
    expect(COMPLAINT_ID_RE.test("CIR-2026-000001")).toBe(true);
    expect(COMPLAINT_ID_RE.test("INC-2026-000001")).toBe(false);
    expect(COMPLAINT_ID_RE.test("CIR-26-000001")).toBe(false);
    expect(COMPLAINT_ID_RE.test("CIR-2026-1")).toBe(false);

    expect(() => formatComplaintId("26", 1)).toThrow();
    expect(() => formatComplaintId("2026", 0)).toThrow();
    expect(() => formatComplaintId("2026", MAX_COMPLAINT_SEQUENCE + 1)).toThrow();
    expect(() => formatComplaintId("2026", 1.5)).toThrow();
  });

  it("parses year from CIR IDs and returns null for legacy INC IDs", () => {
    expect(parseComplaintIdYear("CIR-2026-000042")).toBe("2026");
    expect(parseComplaintIdYear("INC-1735000000000")).toBeNull();
    expect(parseComplaintIdYear("SEED-001")).toBeNull();
  });

  it("rejects skipping, lowering, reusing, or mismatching counter transitions", () => {
    // Valid first and second transitions
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: null,
        nextLast: 1,
        nextIncidentId: "CIR-2026-000001",
      })
    ).toBe(true);
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 1,
        nextLast: 2,
        nextIncidentId: "CIR-2026-000002",
      })
    ).toBe(true);

    // Skipping on create (null -> 2) and update (1 -> 3)
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: null,
        nextLast: 2,
        nextIncidentId: "CIR-2026-000002",
      })
    ).toBe(false);
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 1,
        nextLast: 3,
        nextIncidentId: "CIR-2026-000003",
      })
    ).toBe(false);

    // Lowering or reusing
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 2,
        nextLast: 1,
        nextIncidentId: "CIR-2026-000001",
      })
    ).toBe(false);
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 2,
        nextLast: 2,
        nextIncidentId: "CIR-2026-000002",
      })
    ).toBe(false);

    // Mismatched year or ID padding
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 1,
        nextLast: 2,
        nextIncidentId: "CIR-2025-000002",
      })
    ).toBe(false);
    expect(
      isValidCounterTransition({
        year: "2026",
        previousLast: 1,
        nextLast: 2,
        nextIncidentId: "CIR-2026-000003",
      })
    ).toBe(false);
  });

  it("assigns distinct sequential IDs to two simultaneous simulated transactions", async () => {
    const store = new SimulatedCounterStore();
    const [idA, idB] = await Promise.all([
      store.runTransaction("2026"),
      store.runTransaction("2026"),
    ]);

    expect(idA).not.toBe(idB);
    expect([idA, idB].sort()).toEqual(["CIR-2026-000001", "CIR-2026-000002"]);
    expect(store.size).toBe(2);
    expect(store.read()).toEqual({
      version: 2,
      last: 2,
      lastIncidentId: "CIR-2026-000002",
    });
  });
});
