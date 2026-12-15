/* oxlint-disable t3code/no-untranslated-copy -- private operator controls */
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

const definitions = [
  {
    key: "labels",
    title: "Routine labels",
    unit: "",
    max: 1,
    detail:
      "Bug, documentation, enhancement, help wanted or good first issue alongside symphony-pending.",
  },
  {
    key: "attempts",
    title: "Previous attempts",
    unit: "attempts",
    max: 2,
    detail: "Applies before a new attempt. After three attempts, further launches always stop.",
  },
  {
    key: "load",
    title: "Team usage",
    unit: "% full",
    max: 100,
    detail: "Based on occupied and reserved slots. A full pool always stops admission.",
  },
  {
    key: "pickup",
    title: "No worker yet",
    unit: "minutes",
    max: 1440,
    detail: "Evaluated when you check pickup. A running worker is never interrupted.",
  },
] as const;
type Key = (typeof definitions)[number]["key"];
type Rule = { mode: "block" | "notify" | "warn" | "log"; threshold: number };
export type Rules = Record<Key, Rule>;
export type Update = { scope: "team" | "project"; rules: Partial<Rules> };
const modes = {
  log: "Log only",
  warn: "Warn here",
  notify: "Notify inbox",
  block: "Block launch",
} as const;
export function SymphonyRules({
  policy,
  overrides,
  project,
  save,
  locked,
  onDraft,
}: {
  policy: Rules;
  overrides: Partial<Rules>;
  project: string;
  save: (update: Update) => void;
  locked: boolean;
  onDraft: (editing: boolean) => void;
}) {
  const [scope, setScope] = useState<"team" | "project">(project ? "project" : "team");
  const base = scope === "project" ? overrides : policy;
  const [draft, changeDraft] = useState<Partial<Rules> | null>(null);
  function setDraft(next: Partial<Rules> | null) {
    changeDraft(next);
    onDraft(next !== null);
  }
  const rules = draft ?? base;
  const valid = definitions.every(({ key, max }) => {
    const n = (rules[key] ?? policy[key]).threshold;
    return Number.isInteger(n) && n > 0 && n <= max;
  });
  return (
    <details className="rounded-lg border text-sm">
      <summary className="cursor-pointer px-4 py-3 font-medium">When to block or notify</summary>
      <div className="space-y-3 px-4 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="font-medium">
            Apply to{" "}
            <select
              aria-label="Policy scope"
              className="rounded-md border bg-background px-2 py-1.5"
              disabled={!!draft}
              value={scope}
              onChange={(e) => setScope(e.target.value === "team" ? "team" : "project")}
            >
              <option value="team">Team defaults</option>
              {project && <option value="project">{project}</option>}
            </select>
          </label>
        </div>
        <p className="text-muted-foreground">
          {scope === "team"
            ? "Applies to all projects unless they override a rule."
            : "Choose Use team to follow future team changes."}{" "}
          Warnings stay here. Notifications go to the shared Delivery inbox. Both allow work to
          continue.
        </p>
        <div className="divide-y border-y">
          {definitions.map(({ key, title, detail, max, unit }) => {
            const rule = rules[key] ?? policy[key];
            const inherited = scope === "project" && !rules[key];
            return (
              <div
                key={key}
                className="grid gap-2 py-3 sm:grid-cols-[1fr_8rem_11rem] sm:items-center"
              >
                <div>
                  <div className="font-medium">{title}</div>
                  <p className="text-xs text-muted-foreground">{detail}</p>
                </div>
                <div>
                  {unit && (
                    <label className="flex items-center gap-1.5 text-xs">
                      <Input
                        className="w-20"
                        type="number"
                        aria-label={title + " threshold"}
                        min={1}
                        max={max}
                        disabled={inherited}
                        value={rule.threshold || ""}
                        onChange={(e) =>
                          setDraft({
                            ...rules,
                            [key]: { ...rule, threshold: Number(e.target.value) },
                          })
                        }
                      />
                      {unit}
                    </label>
                  )}
                </div>
                <select
                  aria-label={title + " response"}
                  className="h-9 rounded-md border bg-background px-2"
                  value={inherited ? "inherit" : rule.mode}
                  onChange={(e) => {
                    const selected = e.target.value;
                    const next = { ...rules };
                    if (selected === "inherit") delete next[key];
                    else next[key] = { ...rule, mode: selected as Rule["mode"] };
                    setDraft(next);
                  }}
                >
                  {scope === "project" && (
                    <option value="inherit">Use team · {modes[policy[key].mode]}</option>
                  )}
                  {Object.entries(modes)
                    .filter(([mode]) => key !== "pickup" || mode !== "block")
                    .map(([mode, text]) => (
                      <option key={mode} value={mode}>
                        {text}
                      </option>
                    ))}
                </select>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          The log keeps the latest 500 matches. Inbox notices expire after 24 hours. Permissions,
          source, ownership, dependencies, tracker holds and release approvals always apply.
        </p>
        {!valid && <p role="alert">Use 1–2 attempts, 1–100% usage and 1–1440 minutes.</p>}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={!draft || !valid || locked}
            onClick={() => save({ scope, rules })}
          >
            {scope === "team" ? "Save team policy" : "Save project policy"}
          </Button>
          {draft && (
            <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
              Discard edits
            </Button>
          )}
          {scope === "project" && (
            <Button
              variant="outline"
              size="sm"
              disabled={!Object.keys(rules).length}
              onClick={() => setDraft({})}
            >
              Use team for all
            </Button>
          )}
        </div>
      </div>
    </details>
  );
}
