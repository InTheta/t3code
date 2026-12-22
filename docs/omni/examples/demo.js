const views = {
  handoff: {
    rows: [
      ["Writer", "Other Codex client"],
      ["Message", "Unsent · waiting"],
      ["Retries", "5s · 10s · 20s · 30s"],
    ],
    detail:
      "Close the conversation in the other client. T3 retries on the original thread. Stop cancels the wait.",
  },
  released: {
    rows: [
      ["Writer", "T3 session"],
      ["Message", "Sent once"],
      ["Conversation", "Original thread"],
    ],
    detail: "The other client released the lock. Disconnect for handoff when this turn finishes.",
  },
  stopped: {
    rows: [
      ["Writer", "Other Codex client"],
      ["Message", "Unsent · stopped"],
      ["Scheduled retries", "Cancelled"],
    ],
    detail: "The original conversation stays intact. No duplicate thread was created.",
  },
  symphony: {
    rows: [
      ["Tracker issue", "GH-42"],
      ["Project", "Demo / pricing"],
      ["Team capacity", "1 of 2 busy"],
    ],
    detail:
      "Preview the exact candidate before activating a worker. A preview does not authorize a launch.",
  },
  preview: {
    rows: [
      ["Commit", "a1f3c72"],
      ["Owner", "Sam"],
      ["Admission", "Ready for review"],
    ],
    detail:
      "A real launch requires the checked ticket and matching commit. This demo never dispatches work.",
  },
  health: {
    rows: [
      ["Watcher", "Ready · 6s ago"],
      ["Writer wait", "12s · released"],
      ["Upstream sync", "Conflict · needs review"],
    ],
    detail:
      "A healthy watcher can coexist with a stalled sync. OpenTelemetry records wait outcomes. Optional Healthchecks pings flag missed checks.",
  },
  evidence: {
    rows: [
      ["Pricing replay · PR #148", "Ready for review"],
      ["Risk limit tests · a1f3c72", "12 checks passed"],
      ["Gateway refactor · 57ca10e", "Evidence stale"],
    ],
    detail:
      "Example: the gateway checks ran against an earlier revision. Re-run them on the current PR head.",
  },
  ownership: {
    rows: [
      ["Pricing replay", "Owner: Sam"],
      ["Risk limit tests", "Reviewer: Casey"],
      ["Gateway refactor", "Approval required"],
    ],
    detail:
      "Example: the worktree and pull request identify the change. A named reviewer owns the decision.",
  },
  retention: {
    rows: [
      ["Build-cache proposal", "Review pending"],
      ["Active worktree", "Protected"],
      ["Run transcript", "Retained"],
    ],
    detail:
      "Example: a retention review records what can be reclaimed before an operator applies the cleanup.",
  },
};
const places = {
  local: [
    "Desktop and sidecar on one machine",
    "Use the beta bundle for Windows x64, Apple silicon macOS, or Ubuntu x64.",
    "Provider state and local activity stay on the workstation.",
  ],
  hybrid: [
    "Desktop on your workstation, fleet on your server",
    "Windows beta can run its local activity sidecar while forwarding fleet requests to a remote server.",
    "Connect through authenticated SSH over WireGuard or Tailscale.",
  ],
  remote: [
    "Run T3 and its sidecar on a Linux server",
    "Use the Ubuntu x64 headless bundle, then pair the desktop with that T3 server.",
    "Keep service ports on loopback. Use private SSH forwarding or Tailscale HTTPS for T3.",
  ],
};
function build(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function select(key, value) {
  document
    .querySelectorAll("[data-" + key + "]")
    .forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset[key] === value)),
    );
}
function showView(key) {
  const data = views[key],
    panel = document.querySelector("#demo-panel");
  select("view", { released: "handoff", stopped: "handoff", preview: "symphony" }[key] || key);
  panel.replaceChildren();
  for (const [name, status] of data.rows) {
    const row = build("div", "", "row");
    row.append(
      build("span", name),
      build(
        "span",
        status,
        "label " +
          (/stale|pending|required/.test(status.toLowerCase())
            ? "warn"
            : status.includes(":")
              ? "neutral"
              : ""),
      ),
    );
    panel.append(row);
  }
  panel.append(build("p", data.detail, "detail"));
  const actions = {
    handoff: [
      ["Simulate release", "released"],
      ["Stop retry", "stopped"],
    ],
    released: [["Reset handoff", "handoff"]],
    stopped: [["Reset handoff", "handoff"]],
    symphony: [["Preview admission", "preview"]],
    preview: [["Back to issue", "symphony"]],
  };
  for (const [label, next] of actions[key] || []) {
    const action = build("button", label, "demo-action");
    action.type = "button";
    action.onclick = () => {
      showView(next);
      panel.querySelector("button")?.focus();
    };
    panel.append(action);
  }
}
function showPlace(key) {
  const [title, ...points] = places[key],
    panel = document.querySelector("#place-panel");
  select("place", key);
  const list = build("ul", "");
  for (const point of points) list.append(build("li", point));
  panel.replaceChildren(build("h3", title), list);
}
document
  .querySelectorAll("[data-view]")
  .forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
document
  .querySelectorAll("[data-place]")
  .forEach((b) => b.addEventListener("click", () => showPlace(b.dataset.place)));
showView("evidence");
showPlace("local");
