import "~/index.css";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import type { Inbox, Proposal } from "~/lib/sidecarApi";
import { decideProposal, manageInboxCard, proposeCleanup } from "~/lib/sidecarApi";
import { CleanupProposals } from "./CleanupProposals";
import { InboxPanel } from "./InboxPanel";

vi.mock(import("~/lib/sidecarApi"), async (original) => ({
  ...(await original()),
  proposeCleanup: vi.fn(async () => ({ ok: true as const })),
  decideProposal: vi.fn(async () => ({ ok: true as const })),
  manageInboxCard: vi.fn(async () => ({ ok: true as const })),
}));

const inbox: Inbox = {
  generatedAt: "now",
  truncated: false,
  channels: ["stdout", "slack"],
  configError: null,
  items: [
    {
      id: "quota-decision:s1",
      kind: "quota-decision",
      severity: "action",
      title: "LAB-1: implementation stage paused on provider quota",
      detail: "Approve or decline a handoff.",
      link: "/delivery?run=85c0326b-52e0-46dc-899d-d451c5afb228",
    },
    {
      id: "head-moved:GH-2:bbbbbbbb",
      kind: "head-moved",
      severity: "warning",
      title: "GH-2: PR #4 changed after it was published",
      detail: "Head moved.",
      link: "/delivery?view=fleet&fleetTask=GH-2",
      cardToken: "a".repeat(64),
    },
    {
      id: "ready-for-pr:x",
      kind: "ready-for-pr",
      severity: "info",
      title: "LAB-2: QA passed",
      detail: "Ready.",
      link: null,
    },
  ],
};

it("lists what needs a person first and says where new items are also sent", async () => {
  await using screen = await render(<InboxPanel inbox={inbox} onRefresh={() => {}} />);
  await expect.element(screen.getByText("Needs you · 1")).toBeVisible();
  await expect.element(screen.getByText("Worth a look · 1")).toBeVisible();
  await expect.element(screen.getByText("For your information · 1")).toBeVisible();
  await expect.element(screen.getByText("New items are also sent to slack.")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "Open" }).first()).toBeVisible();
  await expect
    .element(screen.getByText(/leaves its task and publication state intact/))
    .toBeVisible();
});

it("links to the exact task and can restore a dismissed alert", async () => {
  const notice = inbox.items[1];
  if (!notice) throw new Error("Missing publication alert fixture");
  const item = { ...notice, dismissed: true };
  const refreshed = vi.fn();
  await using screen = await render(
    <InboxPanel inbox={{ ...inbox, items: [item] }} onRefresh={refreshed} />,
  );
  await expect.element(screen.getByText("Nothing is waiting on you.")).toBeVisible();
  await screen.getByRole("button", { name: "Show dismissed (1)" }).click();
  await expect
    .element(screen.getByRole("link", { name: "Open" }))
    .toHaveAttribute("href", "/delivery?view=fleet&fleetTask=GH-2");
  await screen.getByRole("button", { name: /Restore alert/ }).click();
  await vi.waitFor(() => expect(manageInboxCard).toHaveBeenCalledWith(item, expect.anything()));
  await vi.waitFor(() => expect(refreshed).toHaveBeenCalled());
});

it("lets the operator find, review and cancel an obsolete request before closing it", async () => {
  const request = {
    id: "needs-human:1234567890abcdef",
    kind: "needs-human",
    severity: "action" as const,
    title: "GH-327 rollout",
    detail: "Expired sign-off",
    link: "/delivery?view=fleet&fleetTask=GH-327&request=1234567890abcdef",
  };
  const refreshed = vi.fn();
  vi.mocked(manageInboxCard).mockClear();
  await using screen = await render(
    <InboxPanel inbox={{ ...inbox, items: [...inbox.items, request] }} onRefresh={refreshed} />,
  );
  await screen.getByRole("searchbox", { name: "Search inbox" }).fill("gh-327");
  await expect.element(screen.getByText("Needs you · 1")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Open" }))
    .toHaveAttribute("href", request.link);
  const dismiss = screen.getByRole("button", { name: /Dismiss request/ });
  await dismiss.click();
  await expect.element(screen.getByText(/without granting approval/)).toBeVisible();
  await screen.getByRole("button", { name: "Cancel" }).click();
  expect(manageInboxCard).not.toHaveBeenCalled();
  await dismiss.click();
  await screen.getByRole("button", { name: "Close as unnecessary" }).click();
  await vi.waitFor(() => expect(manageInboxCard).toHaveBeenCalledWith(request, expect.anything()));
  await vi.waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1));
});

it("keeps a failed dismissal actionable and lets the operator retry the connection", async () => {
  const refreshed = vi.fn();
  vi.mocked(manageInboxCard).mockResolvedValueOnce({ ok: false, message: "Alert changed." });
  {
    await using screen = await render(<InboxPanel inbox={inbox} onRefresh={refreshed} />);
    await screen.getByRole("button", { name: /Dismiss alert/ }).click();
    await expect.element(screen.getByRole("alert")).toHaveTextContent("Alert changed.");
    await expect.element(screen.getByRole("button", { name: /Dismiss alert/ })).toBeEnabled();
    expect(refreshed).not.toHaveBeenCalled();
  }
  await using screen = await render(<InboxPanel inbox={null} onRefresh={refreshed} />);
  await screen.getByRole("button", { name: "Retry" }).click();
  expect(refreshed).toHaveBeenCalledTimes(1);
});

it("says when nothing is waiting, when settings are bad and when the sidecar is away", async () => {
  {
    await using screen = await render(
      <InboxPanel
        inbox={{ ...inbox, items: [], configError: "channels must be a list" }}
        onRefresh={() => {}}
      />,
    );
    await expect.element(screen.getByText("Nothing is waiting on you.")).toBeVisible();
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect
      .element(screen.getByText(/defaults are in use: channels must be a list/))
      .toBeVisible();
  }
  await using screen = await render(<InboxPanel inbox={null} onRefresh={() => {}} />);
  await expect.element(screen.getByText(/sidecar inbox is unavailable/)).toBeVisible();
});

const proposal = (extra: Partial<Proposal> = {}): Proposal => ({
  id: "0123456789abcdef",
  status: "pending",
  createdAt: "c",
  expiresAt: "2026-11-27T00:00:00+00:00",
  totalBytes: 5 * 1024 ** 3,
  itemCount: 2,
  byKind: { snapshot: { count: 2, bytes: 5 * 1024 ** 3 } },
  keptByReason: {},
  items: [
    {
      kind: "snapshot",
      task: "GH-1",
      sha: "a".repeat(40),
      bytes: 3 * 1024 ** 3,
      ageDays: 30,
      reason: "older than 7 days",
    },
  ],
  itemsTruncated: false,
  decidedBy: null,
  applied: null,
  ...extra,
});

it("shows a pending proposal and records approval without deleting anything itself", async () => {
  vi.mocked(decideProposal).mockClear();
  const changed = vi.fn();
  await using screen = await render(
    <CleanupProposals proposals={[proposal()]} onChanged={changed} />,
  );
  await expect.element(screen.getByText("Waiting for approval")).toBeVisible();
  await expect.element(screen.getByText("5.0 GiB · 2 items")).toBeVisible();
  await expect.element(screen.getByText(/does not\s+delete anything/)).toBeVisible();
  await screen.getByRole("button", { name: "Approve" }).click();
  await vi.waitFor(() => expect(decideProposal).toHaveBeenCalledTimes(1));
  expect(vi.mocked(decideProposal).mock.calls[0]?.slice(0, 2)).toEqual([
    "0123456789abcdef",
    "approve",
  ]);
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
});

it("offers decisions only while pending and shows what an applied proposal did", async () => {
  await using screen = await render(
    <CleanupProposals
      proposals={[
        proposal({
          status: "applied",
          decidedBy: "will",
          applied: { removed: 2, skipped: 0, failed: 0, freedBytes: 5 * 1024 ** 3 },
        }),
      ]}
      onChanged={() => {}}
    />,
  );
  await expect.element(screen.getByText("Applied", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText(/Removed 2, skipped 0, failed 0, freed 5.0 GiB/))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("proposes a cleanup on request and reports a refusal", async () => {
  vi.mocked(proposeCleanup).mockClear();
  vi.mocked(proposeCleanup).mockResolvedValueOnce({
    ok: false,
    message: "Changing the sidecar needs operator access.",
  });
  await using screen = await render(<CleanupProposals proposals={[]} onChanged={() => {}} />);
  await expect.element(screen.getByText("No proposals yet.")).toBeVisible();
  await screen.getByRole("button", { name: "Propose a cleanup now" }).click();
  await expect
    .element(screen.getByText("Changing the sidecar needs operator access."))
    .toBeVisible();
  expect(proposeCleanup).toHaveBeenCalledTimes(1);
});
