/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  decideRequest,
  inboxRequestId,
  inboxSearch,
  manageInboxCard,
  type Inbox,
  type InboxItem,
  type Severity,
} from "~/lib/sidecarApi";

const heading: Record<Severity, string> = {
  action: "Needs a decision",
  warning: "Review",
  info: "Updates",
};
const order = ["action", "warning", "info"] as const;
const colours = {
  action: "bg-warning",
  warning: "bg-primary",
  info: "bg-muted-foreground",
};

export function CardAction({
  item,
  onRefresh,
  allowClose = false,
}: {
  item: InboxItem;
  onRefresh: () => void;
  allowClose?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = allowClose && !item.dismissed ? inboxRequestId(item) : null;
  const label = item.dismissed ? "Restore" : "Ignore";
  if (!request && !item.cardToken) return null;
  const apply = async (close: boolean) => {
    if (busy || (close && !request)) return;
    setBusy(true);
    setError(null);
    const signal = AbortSignal.timeout(15000);
    try {
      const result =
        close && request
          ? await decideRequest(request, "dismiss", signal)
          : await manageInboxCard(item, signal);
      if (result.ok) {
        setConfirming(false);
        onRefresh();
      } else setError(result.message);
    } catch {
      setError("Could not confirm the change. Refresh before trying again.");
    }
    setBusy(false);
  };
  return (
    <div className="grid max-w-sm gap-1">
      {confirming ? (
        <div className="grid gap-2 rounded-md border p-3">
          <p>
            Close this request for everyone? This can unblock the task without granting approval.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void apply(true)}
            >
              Close as unnecessary
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {item.cardToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={label + " · " + item.title}
              disabled={busy}
              onClick={() => void apply(false)}
            >
              {busy ? "Saving…" : label}
            </Button>
          )}
          {request && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={"Close request · " + item.title}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Close request…
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Item({ item, onRefresh }: { item: InboxItem; onRefresh: () => void }) {
  const search = inboxSearch(item.link);
  const task = item.taskId || search?.fleetTask || search?.ticket;
  const date = item.deadline && Date.parse(item.deadline);
  const due =
    typeof date === "number" && Number.isFinite(date)
      ? new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
      : null;
  const title =
    task && item.title.startsWith(task + ": ") ? item.title.slice(task.length + 2) : item.title;
  const open = search?.request
    ? "Review request"
    : search?.fleetTask
      ? "Open task"
      : search?.view === "sidecar"
        ? "Open settings"
        : search?.run || search?.ticket
          ? "View run"
          : "Open";
  return (
    <li className="grid min-w-0 gap-2 px-4 py-3 text-sm hover:bg-muted/25">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {task && <strong className="text-foreground">{task}</strong>}
        <span className="capitalize">{item.kind.replaceAll(/[-_]/g, " ")}</span>
        {item.owner && <span>Owner · {item.owner}</span>}
        {(due || item.expired || item.stale) && (
          <span className={item.expired || item.stale ? "font-medium text-warning" : ""}>
            {item.expired ? "Expired" : item.stale ? "Outdated" : "Due"} {due}
          </span>
        )}
      </div>
      <h3 className="font-medium wrap-anywhere">{title}</h3>
      {item.nextAction && (
        <p className="wrap-anywhere">
          <span className="font-medium">Next step · </span>
          {item.nextAction}
        </p>
      )}
      {item.detail &&
        (item.nextAction ? (
          <details className="text-muted-foreground">
            <summary className="cursor-pointer text-xs">Why this appeared</summary>
            <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{item.detail}</p>
          </details>
        ) : (
          <p className="text-muted-foreground wrap-anywhere">{item.detail}</p>
        ))}
      <div className="flex flex-wrap items-start gap-2">
        {search && search.view !== "inbox" && (
          <Link
            className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-85"
            to="/delivery"
            search={search}
          >
            {open}
          </Link>
        )}
        <CardAction item={item} onRefresh={onRefresh} allowClose />
      </div>
    </li>
  );
}

function ClearOutdated({ items, onRefresh }: { items: InboxItem[]; onRefresh: () => void }) {
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const clear = async () => {
    setBusy(true);
    let failed = 0;
    for (const item of items) {
      try {
        if (!(await manageInboxCard(item, AbortSignal.timeout(8000))).ok) failed++;
      } catch {
        failed++;
      }
    }
    setBusy(false);
    setPending(false);
    if (failed)
      setMessage("Could not clear " + failed + ". Refresh and check the remaining alerts.");
    onRefresh();
  };
  return (
    <div className="text-sm">
      {pending ? (
        <div className="rounded-lg border p-3">
          <p>
            Move these outdated alerts to Ignored for everyone? All tasks and requests will remain
            open.
          </p>
          <ul className="my-2 max-h-40 list-inside list-disc overflow-auto text-muted-foreground">
            {items.map((item) => (
              <li className="wrap-anywhere" key={item.id}>
                {item.title}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void clear()}>
              {busy ? "Clearing…" : "Move to Ignored"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setPending(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setPending(true)}>
          Clear outdated ({items.length})
        </Button>
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  );
}

export function InboxPanel({ inbox, onRefresh }: { inbox: Inbox | null; onRefresh: () => void }) {
  const [ignored, setIgnored] = useState(false);
  const [priority, setPriority] = useState<Severity | null>(null);
  const [search, setSearch] = useState("");
  const [byOwner, setByOwner] = useState(false);
  if (!inbox)
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <p role="status">The sidecar inbox is unavailable. Check the connection above.</p>
        <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
          Retry
        </Button>
      </div>
    );
  const query = search.trim().toLowerCase();
  const ignoredCount = inbox.items.filter((item) => item.dismissed).length;
  const notified = inbox.channels.filter((channel) => channel !== "stdout");
  const matches = inbox.items.filter(
    (item) =>
      Boolean(item.dismissed) === ignored &&
      (!query ||
        [
          item.title,
          item.detail,
          item.kind.replaceAll(/[-_]/g, " "),
          item.id,
          item.taskId,
          item.owner,
          item.nextAction,
          inboxSearch(item.link)?.fleetTask,
        ].some((value) => value?.toLowerCase().includes(query))),
  );
  const visible = matches.filter((item) => !priority || priority === item.severity);
  const outdated = visible.filter(
    (item) =>
      !item.dismissed &&
      item.cardToken &&
      item.stale &&
      item.severity !== "action" &&
      !inboxRequestId(item),
  );
  const grouped = new Map<string, InboxItem[]>();
  for (const severity of order) {
    for (const item of visible) {
      if (item.severity !== severity) continue;
      const key = byOwner ? item.owner || "Unassigned" : heading[severity];
      const group = grouped.get(key) ?? [];
      group.push(item);
      grouped.set(key, group);
    }
  }
  return (
    <section className="mt-5 grid max-w-5xl gap-4" aria-label="Delivery inbox">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{ignored ? "Ignored alerts" : "Team inbox"}</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            {ignored
              ? "Restore an alert to bring it back to the shared inbox."
              : "Ignore hides an alert for everyone. The task stays open. You can restore it from Ignored."}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={() => {
            setIgnored(!ignored);
            setPriority(null);
            setSearch("");
          }}
        >
          {ignored ? "Back to inbox" : "Ignored (" + ignoredCount + ")"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          type="search"
          aria-label="Search inbox"
          placeholder="Find a task, person or request"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-auto rounded-md border bg-transparent px-3 py-2"
        />
        <select
          className="rounded-md border bg-background px-2 py-2"
          aria-label="Group by"
          value={byOwner ? "owner" : "priority"}
          onChange={(e) => setByOwner(e.target.value === "owner")}
        >
          <option value="priority">Group by priority</option>
          <option value="owner">Group by owner</option>
        </select>
      </div>
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Filter by priority"
      >
        {([null, ...order] as const).map((key) => (
          <Button
            key={key ?? "all"}
            size="sm"
            type="button"
            variant={priority === key ? "secondary" : "ghost"}
            aria-pressed={priority === key}
            onClick={() => setPriority(key)}
          >
            {key ? heading[key] : "All"} (
            {key ? matches.filter((i) => i.severity === key).length : matches.length})
          </Button>
        ))}
        {(search || priority) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setPriority(null);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {outdated.length > 0 && (
        <ClearOutdated
          key={outdated.map((i) => i.cardToken).join(",")}
          items={outdated}
          onRefresh={onRefresh}
        />
      )}
      {inbox.configError && (
        <p className="text-sm text-destructive" role="alert">
          Notification settings are invalid and defaults are in use: {inbox.configError}
        </p>
      )}
      {!visible.length && (
        <p className="rounded-lg border p-4 text-sm" role="status">
          {query || priority
            ? "No items match your filters."
            : ignored
              ? "No ignored alerts."
              : "Nothing is waiting on you."}
        </p>
      )}
      {Array.from(grouped, ([key, items]) => (
        <details open key={key} className="min-w-0 rounded-lg border">
          <summary className="cursor-pointer rounded-lg bg-muted/40 px-4 py-2 text-sm font-medium">
            <span
              className={
                "mx-2 inline-block size-2 rounded-full " + colours[items[0]?.severity ?? "info"]
              }
            />
            {key} · {items.length}
          </summary>
          <ul className="divide-y">
            {items.map((item) => (
              <Item key={item.id} item={item} onRefresh={onRefresh} />
            ))}
          </ul>
        </details>
      ))}
      {inbox.truncated && (
        <p className="text-sm text-muted-foreground">
          Only part of the inbox is shown. Counts apply to the loaded items.
        </p>
      )}
      {notified.length > 0 && (
        <p className="text-xs text-muted-foreground">
          New items are also sent to {notified.join(", ")}.
        </p>
      )}
    </section>
  );
}
