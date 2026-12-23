import { it, expect } from "vite-plus/test";
import { linkedGitHubForm } from "./linkedGitHubForm";
const input = {
  owner: "Team",
  repo: "App",
  head: "fix/mobile",
  base: "main",
  title: "Recover startup",
};
const time = "2026-12-23T08:00:47Z";
const link = {
  host: "github.com",
  repository: "team/app",
  number: 42,
  source: "agent" as const,
  linkedAt: "2026-12-23T08:01:28Z",
  url: "https://github.com/Team/App/pull/42",
  snapshot: {
    title: input.title,
    headBranch: input.head,
    baseBranch: input.base,
    state: "merged" as const,
    mergedAt: "2026-12-23T08:22:12Z",
  },
};
it("reconciles a later connector's open and merged PR against the original form", () => {
  expect(linkedGitHubForm(input, time, [])).toBeNull();
  const open = { ...link, snapshot: { ...link.snapshot, state: "open" as const, mergedAt: null } };
  expect(linkedGitHubForm(input, time, [open])).toBe(open);
  expect(linkedGitHubForm(input, time, [link])).toBe(link);
});
it("preserves pending forms when the source, branch or title differs", () => {
  for (const patch of [
    { owner: "other" },
    { repo: "wrong" },
    { head: "Fix/mobile" },
    { head: "fork:fix/mobile" },
    { base: "dev" },
    { title: "Another" },
  ]) {
    expect(linkedGitHubForm({ ...input, ...patch }, time, [link])).toBeNull();
  }
});
it("does not use ambiguous, older, dismissed or untrusted records", () => {
  for (const links of [
    [link, link],
    [{ ...link, snapshot: null }],
    [{ ...link, source: "stack-dismissed" as const }],
    [{ ...link, url: "https://example.org" }],
    [{ ...link, linkedAt: "2026-12-22T00:00:00Z" }],
    [{ ...link, snapshot: { ...link.snapshot, mergedAt: "2026-12-22T00:00:00Z" } }],
  ]) {
    expect(linkedGitHubForm(input, time, links)).toBeNull();
  }
});
