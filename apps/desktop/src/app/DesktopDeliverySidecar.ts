import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopObservability from "./DesktopObservability.ts";
import * as DesktopLocalEnvironmentAuth from "../backend/DesktopLocalEnvironmentAuth.ts";

const { logWarning, logInfo } = DesktopObservability.makeComponentLogger("delivery-sidecar");

// Read only the installer-generated assignments. Older installs have no separate manifest.
export function readSidecarLaunch(script: string, override?: string) {
  const mode = /^\$mode = '(Local|Hybrid|Remote)'\r?$/m.exec(script)?.[1];
  const port = /^\$port = (\d{4,5})\r?$/m.exec(script)?.[1];
  if (
    !mode ||
    !port ||
    Number(port) < 1024 ||
    Number(port) > 65535 ||
    (override !== undefined && override !== port) ||
    !script.includes("[switch]$WatchSidecar")
  )
    return;
  return { port, mode: mode === "Remote" ? "fleet" : mode.toLowerCase() };
}

export function matchesSidecar(mode: string, value: unknown) {
  const source = (s: unknown) =>
    !!s && typeof s === "object" && "host" in s && typeof s.host === "string" && !!s.host.trim();
  return (
    !!value &&
    typeof value === "object" &&
    "mode" in value &&
    value.mode === mode &&
    (mode === "fleet" || ("local" in value && source(value.local))) &&
    (mode === "local" || ("fleet" in value && source(value.fleet)))
  );
}

export const superviseDeliverySidecar = Effect.fn("desktop.superviseDeliverySidecar")(function* (
  base: URL,
) {
  const desktop = yield* DesktopEnvironment.DesktopEnvironment;
  if (!desktop.isPackaged || desktop.platform !== "win32" || desktop.isDevelopment) return;
  const env = yield* HostProcess.Environment;
  if (!env.LOCALAPPDATA || !env.SystemRoot) return;
  const dir = desktop.path.join(env.LOCALAPPDATA, "T3Omni");
  const launcher = desktop.path.join(dir, "Start-T3Omni.ps1");
  const fs = yield* FileSystem.FileSystem;
  const script = yield* fs.readFileString(launcher).pipe(Effect.orElseSucceed(() => ""));
  const config = readSidecarLaunch(script, env.T3CODE_DELIVERY_SIDECAR_PORT);
  if (!config) return;
  // Set before the first native backend spawn, including taskbar and update restarts.
  env.T3CODE_DELIVERY_SIDECAR_PORT = config.port;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const auth = yield* DesktopLocalEnvironmentAuth.DesktopLocalEnvironmentAuth;
  const client = yield* HttpClient.HttpClient;
  const command = ChildProcess.make(
    desktop.path.join(env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      launcher,
      "-WatchSidecar",
    ],
    { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true },
  );
  const probe = Effect.gen(function* () {
    const token = yield* auth.getBearerToken;
    const request = HttpClientRequest.get(
      new URL("/delivery-sidecar/v1/sidecar/identity", base),
    ).pipe(HttpClientRequest.bearerToken(token));
    const response = yield* client.execute(request);
    return response.status === 200 && matchesSidecar(config.mode, yield* response.json);
  }).pipe(
    Effect.timeout("18 seconds"),
    Effect.orElseSucceed(() => false),
  );
  // A single worker owns both local and SSH recovery. Its named mutex also covers sign-in.
  let running = false;
  let healthy: boolean | undefined;
  const check = Effect.gen(function* () {
    if (
      yield* fs
        .exists(desktop.path.join(dir, "pause-sidecar-recovery"))
        .pipe(Effect.orElseSucceed(() => true))
    )
      return;
    if (!running && !healthy) {
      running = true;
      yield* spawner.exitCode(command).pipe(
        Effect.ignore,
        Effect.ensuring(
          Effect.sync(() => {
            running = false;
          }),
        ),
        Effect.forkScoped,
      );
    }
    const next = yield* probe;
    if (next !== healthy) {
      healthy = next;
      if (next) yield* logInfo("delivery sidecar identity verified", config);
      else yield* logWarning("delivery sidecar identity unavailable or unexpected", config);
    }
  });
  yield* check.pipe(Effect.andThen(Effect.sleep("20 seconds")), Effect.forever, Effect.forkScoped);
});
