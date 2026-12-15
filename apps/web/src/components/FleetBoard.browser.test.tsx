import { expect, it, vi } from "vite-plus/test";
import { render } from "../../test/render";
import { parseFleetOverview } from "~/lib/sidecarApi";

import { FleetBoard } from "./FleetBoard";
import "~/index.css";

const requests = [
  { id: "aaaaaaaaaaaaaaaa", action: "Check the deployment", grantor: "Alex" },
  { id: "bbbbbbbbbbbbbbbb", action: "Review the plan", grantor: "Robin" },
];
const overview = parseFleetOverview({
  version: 1,
  summary: { pipeline: {}, byState: { merged: 1 } },
  tasks: [
    { task: "GH-1", title: "Old task", state: "merged" },
    {
      task: "approval",
      title: "Urgent handoff",
      state: "running",
      phase: "waiting-human",
      source: "track",
      owner: "Alex",
      openRequests: requests,
    },
    { task: "complete", title: "Finished work", state: "closed", phase: "done", source: "track" },
  ],
});

it("requires confirmation for the exact linked request and never substitutes another request", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ ok: true }));
  const refresh = vi.fn();
  const token = "c".repeat(64);
  const inbox = {
    generatedAt: "",
    truncated: false,
    configError: null,
    channels: [],
    items: requests.map((request) => ({
      id: "needs-human:" + request.id,
      kind: "needs-human",
      severity: "action" as const,
      title: request.action,
      detail: "",
      link: "/delivery?view=fleet&fleetTask=approval&request=" + request.id,
      cardToken: request.id.startsWith("b") ? token : "a".repeat(64),
    })),
  };
  await using screen = await render(
    <FleetBoard
      overview={overview}
      focusTask="approval"
      inbox={inbox}
      focusRequest="bbbbbbbbbbbbbbbb"
      onRefresh={refresh}
    />,
  );
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  expect(screen.container.textContent).not.toContain("Check the deployment");
  await button("Ignore · Review the plan").click();
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "/delivery-sidecar/v1/sidecar/inbox/" + token,
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ decision: "dismiss" }) }),
  );
  send.mockClear();
  refresh.mockClear();
  await button("Mark done").click();
  await button("Cancel").click();
  await button("Close as unnecessary").click();
  expect(send).not.toHaveBeenCalled();
  await button("Confirm closure").click();
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "/delivery-sidecar/v1/sidecar/needs-human/bbbbbbbbbbbbbbbb",
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ decision: "dismiss" }) }),
  );
  expect(refresh).toHaveBeenCalledOnce();
  await screen.rerender(
    <FleetBoard
      overview={overview}
      focusTask="approval"
      focusRequest="cccccccccccccccc"
      onRefresh={refresh}
    />,
  );
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("This request is no longer open on approval.");
  await expect.element(button("Mark done")).not.toBeInTheDocument();
});

it("keeps narrow screens usable and highlights requests before completed work", async () => {
  const container = document.createElement("div");
  container.style.width = "288px";
  await using screen = await render(<FleetBoard overview={overview} onRefresh={vi.fn()} />, {
    container,
  });
  expect(container.querySelector("li summary")?.textContent).toContain("Urgent handoff");
  expect(container.querySelector("ul")?.textContent).not.toContain("Closed unmerged");
  await screen.getByText("Urgent handoff").click();
  expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
  await screen.getByRole("button", { name: /Finished · 2/ }).click();
  await expect.element(screen.getByText("Urgent handoff")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Clear filters" }).click();
  await screen.getByRole("searchbox").fill("Robin");
  await expect.element(screen.getByText("Urgent handoff")).toBeVisible();
  await expect.element(screen.getByText("Finished work")).not.toBeInTheDocument();
});
