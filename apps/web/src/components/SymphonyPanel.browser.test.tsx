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
