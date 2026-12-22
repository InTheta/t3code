import { expect, it, vi } from "vite-plus/test";
import { render } from "../../test/render";
import { SymphonyPanel } from "./SymphonyPanel";
const snapshot = {
  projects: ["Org/Test"],
  tracker: "Org/Tracker",
  revision: "rev",
  native: 1,
  team: 4,
  defaults: { "Org/Test": { route: "symphony" as const, slots: 2 } },
  busy: 0,
  blockers: [],
};
const task = { ...snapshot, task: "GH-22", project: "Org/Test" };
it("requires an exact preview and an explicit launch, with no replay on reply loss", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...task, ticket: "exact" }))
    .mockRejectedValueOnce(new Error("lost"));
  await using screen = await render(
    <SymphonyPanel snapshot={snapshot} repository="Org/Test" taskId="GH-22" />,
  );
  expect(send).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Check admission" }).click();
  await screen.getByRole("button", { name: "Run with Symphony" }).click();
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
    action: "run",
    project: "Org/Test",
    task: "GH-22",
    ticket: "exact",
  });
  await expect.element(screen.getByText(/No confirmed result/)).toBeVisible();
});
it("shows the tracker blocker and limits without enabling launch", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ...task, blockers: ["Waiting on GH-21"] }));
  await using screen = await render(
    <SymphonyPanel snapshot={snapshot} repository="Org/Test" taskId="GH-22" />,
  );
  await screen.getByRole("button", { name: "Check admission" }).click();
  await expect.element(screen.getByText("Waiting on GH-21")).toBeVisible();
  expect(screen.container.querySelector("article button")).toBeNull();
  expect(send).toHaveBeenCalledOnce();
});

it("saves project defaults separately from team slots and honors the host ceiling", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ...snapshot, team: 3, revision: "second" }));
  await using screen = await render(<SymphonyPanel snapshot={snapshot} repository="Org/Test" />);
  await screen.getByText(/Project defaults & team capacity/).click();
  await screen.getByRole("spinbutton", { name: "Team slots across projects" }).fill("3");
  await screen.getByRole("button", { name: "Save defaults" }).click();
  await expect.element(screen.getByText(/Saved for the team/)).toBeVisible();
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    action: "save",
    revision: "rev",
    project: "Org/Test",
    route: "symphony",
    team: 3,
    slots: 2,
  });
  await expect.element(screen.getByText(/up to 1 concurrent/)).toBeVisible();
});
it("check-only projects cannot launch until the user opts in and checks again", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ ...task, ticket: "reviewed" }));
  await using screen = await render(
    <SymphonyPanel snapshot={{ ...snapshot, defaults: {} }} repository="Org/Test" taskId="GH-22" />,
  );
  await screen.getByRole("button", { name: "Check admission" }).click();
  await expect.element(screen.getByText(/Check only is selected/)).toBeVisible();
  expect(screen.container.querySelector("article button")).toBeNull();
  await screen.getByRole("checkbox").click();
  expect(screen.container.querySelector("article")).toBeNull();
  await screen.getByRole("button", { name: "Check admission" }).click();
  await expect.element(screen.getByRole("button", { name: "Run with Symphony" })).toBeVisible();
  expect(send).toHaveBeenCalledTimes(2);
});

it("recovers a saved request without a second launch after reopening Delivery", async () => {
  const restored = {
    ...snapshot,
    recent: [{ project: "Org/Test", task: "GH-22", requestedAt: 1700000000000 }],
  };
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ...restored, ...task, pickup: "Worker running." }));
  await using screen = await render(<SymphonyPanel snapshot={restored} />);
  await screen.getByText(/Recent Symphony requests/).click();
  await screen.getByRole("button", { name: /GH-22/ }).click();
  await screen.getByRole("button", { name: "Check pickup" }).click();
  await expect.element(screen.getByText(/Worker running/)).toBeVisible();
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    action: "check",
    project: "Org/Test",
    task: "GH-22",
  });
  expect(screen.container.querySelector("article button")).toBeNull();
});

const policy = {
  attempts: { threshold: 2, mode: "warn" },
  labels: { threshold: 1, mode: "block" },
  load: { threshold: 80, mode: "log" },
  pickup: { threshold: 2, mode: "warn" },
} as const;
it("saves a project exception without replacing inherited team rules", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ...snapshot, policy, revision: "next" }));
  await using screen = await render(
    <SymphonyPanel snapshot={{ ...snapshot, policy }} repository="Org/Test" />,
  );
  await screen.getByText("When to block or notify").click();
  await screen
    .getByRole("combobox", { name: "Previous attempts response" })
    .selectOptions("notify");
  await screen.getByRole("spinbutton", { name: "Previous attempts threshold" }).fill("1");
  await screen.getByRole("button", { name: "Save project policy" }).click();
  await expect.element(screen.getByText("Project policy saved.")).toBeVisible();
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    action: "save",
    revision: "rev",
    project: "Org/Test",
    scope: "project",
    rules: { attempts: { mode: "notify", threshold: 1 } },
  });
});
it("configures team rules without a project and does not offer a post-launch block", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ...snapshot, policy, revision: "next" }));
  await using screen = await render(<SymphonyPanel snapshot={{ ...snapshot, policy }} />);
  await screen.getByText("When to block or notify").click();
  const pickup = screen.getByRole("combobox", { name: "No worker yet response" });
  expect(pickup.element().textContent).not.toContain("Block launch");
  await pickup.selectOptions("notify");
  await screen.getByRole("button", { name: "Save team policy" }).click();
  await expect.element(screen.getByText("Team policy saved.")).toBeVisible();
  expect(send).toHaveBeenCalledOnce();
});

it("reads pickup on open and saves a project pause independently of the team", async () => {
  const profile = { ...snapshot, policy, monitor: { team: 2, projects: {} } };
  using send = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) =>
    Response.json(
      init?.method === "PUT"
        ? { ...profile, revision: "next", monitor: { team: 2, projects: { "Org/Test": 0 } } }
        : {
            stale: false,
            error: false,
            total: 1,
            rows: [
              {
                task: "GH-22",
                project: "Org/Test",
                checkedAt: 1770000000,
                detail: "Pickup confirmed.",
              },
            ],
          },
    ),
  );
  await using screen = await render(<SymphonyPanel snapshot={profile} repository="Org/Test" />);
  await expect.element(screen.getByText("Pickup confirmed.")).toBeVisible();
  expect(send).toHaveBeenCalledOnce();
  await screen.getByText("When to block or notify").click();
  await screen.getByRole("combobox", { name: "Background checks" }).selectOptions("0");
  await screen.getByRole("button", { name: "Save project policy" }).click();
  await expect.element(screen.getByText("Project · Off")).toBeVisible();
  expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toMatchObject({
    action: "save",
    scope: "project",
    pickupMinutes: 0,
    project: "Org/Test",
  });
});
it("reports a stale monitor without disabling manual checks", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ stale: true, error: false, total: 0, rows: [] }));
  await using screen = await render(
    <SymphonyPanel
      snapshot={{ ...snapshot, monitor: { team: 1, projects: {} } }}
      repository="Org/Test"
      taskId="GH-22"
    />,
  );
  await expect.element(screen.getByText(/Monitor unavailable/)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Check admission" })).toBeEnabled();
  expect(send).toHaveBeenCalledOnce();
});

it("previews only the configured tracker's issue without authorizing a launch", async () => {
  using send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...task, ticket: "exact" }));
  await using screen = await render(
    <SymphonyPanel snapshot={{ ...snapshot, defaults: {} }} repository="Org/Test" />,
  );
  const input = screen.getByPlaceholder("GH-123");
  await input.fill("https://github.com/Other/Tracker/issues/22");
  await expect.element(screen.getByRole("button", { name: "Check admission" })).toBeDisabled();
  await input.fill("https://github.com/Org/Tracker/issues/22");
  await screen.getByRole("button", { name: "Preview Symphony launch" }).click();
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    action: "check",
    project: "Org/Test",
    task: "GH-22",
  });
  await expect.element(screen.getByRole("button", { name: "Run with Symphony" })).toBeVisible();
});
