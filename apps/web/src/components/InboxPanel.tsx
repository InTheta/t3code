/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { Button } from "~/components/ui/button";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  inboxRequestId,
  inboxSearch,
  manageInboxCard,
  type Inbox,
  type InboxItem,
  type Severity,
} from "~/lib/sidecarApi";

const heading: Record<Severity, string> = {
  action: "Needs you",
  warning: "Worth a look",
  info: "For your information",
};
const badge: Record<Severity, string> = {
  action: "border-warning text-warning",
  warning: "border-border text-muted-foreground",
  info: "border-success text-success",
};

export function CardAction({ item, onRefresh }: { item: InboxItem; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = inboxRequestId(item);
  if (!requestId && !item.cardToken) return null;
  const label = requestId ? "Dismiss request" : item.dismissed ? "Restore alert" : "Dismiss alert";
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await manageInboxCard(item, new AbortController().signal);
      if (result.ok) onRefresh();
      else setError(result.message);
    } catch {
      setError("Could not confirm the change. Refresh to check the current status.");
    }
    setBusy(false);
  };
  return (
    <div className="grid justify-items-start gap-1">
      {confirming ? (
        <div className="grid max-w-xs gap-2 rounded-md border p-2">
          <p>
            Close this request as unnecessary? This may unblock the track without granting approval.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-md border px-3 py-1 disabled:opacity-50"
              type="button"
              disabled={busy}
              onClick={apply}
            >
              {busy ? "Closing…" : "Close as unnecessary"}
            </button>
            <button
              className="rounded-md border px-3 py-1 disabled:opacity-50"
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          className="rounded-md border px-3 py-1 disabled:opacity-50"
          type="button"
          disabled={busy}
          aria-label={`${label}: ${item.title}`}
          onClick={requestId ? () => setConfirming(true) : apply}
        >
          {busy ? "Saving…" : label}
        </button>
      )}
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Item({ item, onRefresh }: { item: InboxItem; onRefresh: () => void }) {
  const search = inboxSearch(item.link);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-normal ${badge[item.severity]}`}
          >
            {item.kind.replaceAll("-", " ")}
          </span>
          {item.title}
        </p>
        <p className="mt-1 text-muted-foreground">{item.detail}</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {search && (
          <Link className="rounded-md border px-3 py-1" to="/delivery" search={search}>
            Open
          </Link>
        )}
        <CardAction item={item} onRefresh={onRefresh} />
      </div>
    </li>
  );
}

export function InboxPanel({ inbox, onRefresh }: { inbox: Inbox | null; onRefresh: () => void }) {
  const [showDismissed, setShowDismissed] = useState(false);
  const [priority, setPriority] = useState<Severity | null>(null);
  const [search, setSearch] = useState("");
  if (inbox === null) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <p role="status">The sidecar inbox is unavailable.</p>
        <button type="button" className="rounded-md border px-3 py-1" onClick={onRefresh}>
          Retry
        </button>
      </div>
    );
  }
  const query = search.trim().toLowerCase();
  const visible = inbox.items.filter(
    (item) =>
      (!priority || item.severity === priority) &&
      Boolean(item.dismissed) === showDismissed &&
      (!query ||
        [
          item.title,
          item.detail,
          item.kind.replaceAll("-", " "),
          inboxSearch(item.link)?.fleetTask ?? "",
          inboxRequestId(item) ?? "",
        ].some((value) => value.toLowerCase().includes(query))),
  );
  const groups = (["action", "warning", "info"] as const).map((severity) => ({
    severity,
    items: visible.filter((item) => item.severity === severity),
  }));
  const dismissedCount = inbox.items.filter((item) => item.dismissed).length;
  const notified = inbox.channels.filter((channel) => channel !== "stdout");
  return (
    <section className="mt-4 grid max-w-3xl gap-4" aria-label="Needs you">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          {notified.length > 0
            ? `New items are also sent to ${notified.join(", ")}.`
            : "No chat notifications are set up. Items only appear here."}
        </p>
        {(dismissedCount > 0 || showDismissed) && (
          <button
            className="rounded-md border px-3 py-1"
            type="button"
            aria-pressed={showDismissed}
            onClick={() => setShowDismissed(!showDismissed)}
          >
            {showDismissed ? "Show active alerts" : `Show dismissed (${dismissedCount})`}
          </button>
        )}
        <button className="rounded-md border px-3 py-1" type="button" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      {(inbox.items.length > 1 || priority) && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter by priority"
        >
          {groups.map(({ severity }) => (
            <Button
              key={severity}
              type="button"
              size="sm"
              variant={priority === severity ? "default" : "outline"}
              aria-pressed={priority === severity}
              onClick={() => setPriority(priority === severity ? null : severity)}
            >
              {heading[severity]}
            </Button>
          ))}
        </div>
      )}
      {(inbox.items.length > 1 || search) && (
        <div className="flex items-center gap-2 text-sm">
          <input
            type="search"
            aria-label="Search inbox"
            placeholder="Find a task, request or alert"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-w-0 flex-1 rounded-md border bg-transparent px-3 py-2"
          />
          {(search || priority) && (
            <button
              type="button"
              className="rounded-md border px-3 py-1"
              onClick={() => {
                setSearch("");
                setPriority(null);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {inbox.configError && (
        <p className="text-sm text-destructive" role="alert">
          Notification settings are invalid and defaults are in use: {inbox.configError}
        </p>
      )}
      {visible.length === 0 && (
        <p className="rounded-lg border p-4 text-sm" role="status">
          {query || priority
            ? "No items match your filters."
            : showDismissed
              ? "No dismissed alerts."
              : "Nothing is waiting on you."}
        </p>
      )}
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <div key={group.severity}>
            <h2 className="mb-2 font-medium">
              {showDismissed ? "Dismissed · " : ""}
              {heading[group.severity]} · {group.items.length}
            </h2>
            <ul className="grid gap-2">
              {group.items.map((item) => (
                <Item item={item} key={item.id} onRefresh={onRefresh} />
              ))}
            </ul>
          </div>
        ))}
      {inbox.truncated && (
        <p className="text-sm text-muted-foreground">Only the first 200 items are shown.</p>
      )}
      <p className="text-xs text-muted-foreground">
        Dismissing an alert leaves its task and publication state intact.
      </p>
    </section>
  );
}
