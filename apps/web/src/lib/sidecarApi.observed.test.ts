import { expect, it } from "vite-plus/test";

import {
  parseHandoffHealth,
  parseObserved,
  parseInbox,
  parseSidecarConnection,
} from "./sidecarApi";

const sample = {
  version: 1,
  available: true,
  windowHours: 24,
  threads: 3,
  runs: { total: 5, byStatus: { completed: 4, failed: 1 } },
  turns: 9,
  tokens: { inputTokens: 1000, cachedInputTokens: 900, outputTokens: 20, cacheHitRate: 0.9 },
  modelCoverage: { turns: 9, recordedOnTurn: 6, rate: 0.667 },
  models: [
    {
      provider: "codex",
      model: "m",
      turns: 9,
      inputTokens: 1000,
      outputTokens: 20,
      cacheHitRate: 0.9,
    },
  ],
  running: [
    { provider: "codex", model: "m", effort: "high", runtimeMode: "full-access", ageHours: 3.5 },
  ],
  runtimeModes: { "full-access": 3 },
  subagents: { sameVendor: 1, differentVendor: 2 },
  pullRequests: [
    { repository: "a/b", number: 4, url: "https://github.com/a/b/pull/4", threads: 1 },
    { repository: "a/b", number: 5, url: "https://evil.example/pull/5", threads: 1 },
  ],
  findings: [
    { severity: "warn", id: "x", message: "careful" },
    { severity: "bogus", id: "y", message: "dropped" },
  ],
};

it("parses an observed payload and keeps only github.com links", () => {
  const parsed = parseObserved(sample);
  expect(parsed?.failedRuns).toBe(1);
  expect(parsed?.cacheHitRate).toBe(0.9);
  expect(parsed?.running[0]?.title).toBeNull();
  expect(parsed?.pullRequests.map((pr) => pr.url)).toEqual(["https://github.com/a/b/pull/4", null]);
  expect(parsed?.findings.map((f) => f.id)).toEqual(["x"]);
});

it("returns null when activity is unavailable or the version is wrong", () => {
  expect(parseObserved({ ...sample, available: false })).toBeNull();
  expect(parseObserved({ ...sample, version: 2 })).toBeNull();
  expect(parseObserved("nope")).toBeNull();
});

it("distinguishes a stale ready report from a live watcher and older snapshots", () => {
  const ready = { state: "ready", checked: 3, retrying: 1 };
  expect(parseHandoffHealth(ready)?.freshness).toBe("unknown");
  expect(parseHandoffHealth({ ...ready, heartbeatAgeSeconds: 90, stale: true })?.freshness).toBe(
    "stale",
  );
  expect(parseHandoffHealth({ ...ready, heartbeatAgeSeconds: 2, stale: false })?.freshness).toBe(
    "current",
  );
  expect(
    parseHandoffHealth({ ...ready, state: "attention", stalled: { missing_output: 2 } })?.stalled,
  ).toEqual([{ reason: "missing output", total: 2 }]);
  expect(
    parseHandoffHealth({ state: "disabled", heartbeatAgeSeconds: null, stale: false })?.state,
  ).toBe("disabled");
  expect(parseHandoffHealth({ ...ready, retrying: -1 })).toBeNull();
});

it("keeps a responder distinct from an owner, with audit details only while ignored", () => {
  const card = {
    id: "id",
    title: "Check",
    severity: "action",
    owner: "Reviewer",
    taskOwner: "Alex",
    ignoredAt: "2026-12-15T00:00:00Z",
    ignoredBy: "Sam",
  };
  const result = parseInbox({
    version: 1,
    items: [card, { ...card, id: "id2", dismissed: true }, { id: "broken" }],
  });
  expect(result?.truncated).toBe(true);
  expect(result?.items[0]).toMatchObject({
    owner: "Reviewer",
    taskOwner: "Alex",
    ignoredBy: null,
    ignoredAt: null,
  });
  expect(result?.items[1]).toMatchObject({ ignoredBy: "Sam", ignoredAt: card.ignoredAt });
});

it("does not mistake one reachable host for a healthy hybrid workspace", () => {
  const local = { host: "office", buildSha: "a".repeat(40) };
  const fleet = { host: "shared" };
  const partial = parseSidecarConnection({ mode: "hybrid", local });
  expect(partial.problem).toContain("Shared service");
  expect(partial.hosts[0]?.build).toBe("a".repeat(12));
  expect(parseSidecarConnection({ mode: "hybrid", local, fleet }).problem).toBeNull();
  expect(
    parseSidecarConnection({ mode: "hybrid", local, fleet, fleetError: 503 }).problem,
  ).toBeTruthy();
  expect(parseSidecarConnection({ mode: "fleet", fleet }).problem).toBeNull();
  expect(parseSidecarConnection({ mode: "local", local }).problem).toBeNull();
  expect(parseSidecarConnection({ mode: "local", fleet }).problem).toBeTruthy();
  expect(parseSidecarConnection({ mode: "unknown", local }).problem).toBeTruthy();
});
