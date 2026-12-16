// oxlint-disable-next-line effecttsgo/node-builtin-import -- Native HMAC signs the exact UTF-8 relay payload.
import * as NodeCrypto from "node:crypto";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as FileSystem from "effect/FileSystem";
import * as Clock from "effect/Clock";
import * as Schema from "effect/Schema";
import * as NodeOS from "node:os";

import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";

import { EnvironmentAuth } from "./auth/EnvironmentAuth.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const prefix = "/delivery-sidecar/v1/";
const ticket = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const pullRequest = /^pull-requests\/[a-z0-9-]+\/(?!\.{1,2}\/)[a-z0-9_.-]+\/[1-9][0-9]*$/i;
const managedRun = /^managed-runs\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sidecarRead =
  /^sidecar\/(?:pickup|symphony|identity|direct-handoffs|observed|status|retention|overview|inbox|quality|retention\/proposals|tracks|tracks\/[A-Za-z0-9][A-Za-z0-9._-]{0,62}|needs-human|needs-human\/[0-9a-f]{16}|provenance\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const sidecarWrite =
  /^sidecar\/(?:symphony|retention(?:\/proposals(?:\/[0-9a-f]{16})?)?|needs-human\/[0-9a-f]{16}|inbox\/[0-9a-f]{64}|tracks\/[A-Za-z0-9][A-Za-z0-9._-]{0,62})$/;
const maxPolicyBody = 4096;
const headers = { "cache-control": "no-store" };

function configuredPort() {
  return Number(process.env.T3CODE_DELIVERY_SIDECAR_PORT);
}

function validPort(port: number) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

const read = HttpRouter.add(
  "GET",
  "/delivery-sidecar/v1/*",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    const resource = path.slice(prefix.length);
    const port = configuredPort();
    if (
      (!validPort(port) && resource !== "sidecar/identity") ||
      !path.startsWith(prefix) ||
      !(
        ticket.test(resource) ||
        pullRequest.test(resource) ||
        managedRun.test(resource) ||
        sidecarRead.test(resource)
      )
    ) {
      return HttpServerResponse.empty({ status: 404, headers });
    }

    const auth = yield* EnvironmentAuth;
    const session = yield* auth.authenticateHttpRequest(request).pipe(Effect.option);
    if (Option.isNone(session)) {
      return HttpServerResponse.empty({ status: 401, headers });
    }
    if (!session.value.scopes.includes("orchestration:read")) {
      return HttpServerResponse.empty({ status: 403, headers });
    }

    if (!validPort(port)) {
      return HttpServerResponse.jsonUnsafe(
        { error: "sidecar_port_unconfigured" },
        { status: 503, headers },
      );
    }

    const client = yield* HttpClient.HttpClient;
    const response = yield* client
      .execute(HttpClientRequest.get(`http://127.0.0.1:${port}${prefix}${resource}`))
      .pipe(
        Effect.flatMap((result) =>
          result.status === 200
            ? Effect.map(result.json, (body) => ({ status: result.status, body }))
            : Effect.succeed({ status: result.status, body: null }),
        ),
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.timeout("15 seconds"),
        Effect.option,
      );
    if (Option.isNone(response) || ![200, 404].includes(response.value.status)) {
      return HttpServerResponse.empty({ status: 502, headers });
    }
    if (response.value.status === 404) {
      return HttpServerResponse.empty({ status: 404, headers });
    }
    return HttpServerResponse.jsonUnsafe(response.value.body, { headers });
  }),
);

/** Operator writes are limited to the listed resources and authenticated scope. */
const writeSidecar = Effect.gen(function* () {
  const port = configuredPort();
  const request = yield* HttpServerRequest.HttpServerRequest;
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  const resource = path.slice(prefix.length);
  if (!validPort(port) || !path.startsWith(prefix) || !sidecarWrite.test(resource)) {
    return HttpServerResponse.empty({ status: 404, headers });
  }
  const auth = yield* EnvironmentAuth;
  const session = yield* auth.authenticateHttpRequest(request).pipe(Effect.option);
  if (Option.isNone(session)) {
    return HttpServerResponse.empty({ status: 401, headers });
  }
  if (!session.value.scopes.includes("orchestration:operate")) {
    return HttpServerResponse.empty({ status: 403, headers });
  }
  const length = Number(request.headers["content-length"]);
  if (
    !Number.isInteger(length) ||
    length < 2 ||
    length > maxPolicyBody ||
    request.headers["content-encoding"] !== undefined ||
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  ) {
    return HttpServerResponse.empty({ status: 400, headers });
  }
  const body = yield* request.json.pipe(Effect.option);
  if (
    Option.isNone(body) ||
    typeof body.value !== "object" ||
    body.value === null ||
    Array.isArray(body.value)
  ) {
    return HttpServerResponse.empty({ status: 400, headers });
  }
  if (
    resource.startsWith("sidecar/tracks/") &&
    (Object.keys(body.value).length === 0 ||
      Object.keys(body.value).some((key) => key !== "owner" && key !== "doing"))
  ) {
    return HttpServerResponse.empty({ status: 400, headers });
  }
  const actor = session.value.subject.slice(0, 64);
  const signed: Record<string, string> = {};
  if (resource === "sidecar/symphony") {
    if (
      !("action" in body.value) ||
      !["check", "run", "save"].includes(String(body.value.action))
    ) {
      return HttpServerResponse.empty({ status: 400, headers });
    }
    if (body.value.action === "run" && !session.value.scopes.includes("source-control:write")) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Marking a tracker issue ready requires source-control write access." },
        { status: 403, headers },
      );
    }
    const key = yield* FileSystem.FileSystem.pipe(
      Effect.flatMap((fs) => fs.readFileString(NodeOS.homedir() + "/.t3-symphony.key")),
      Effect.provide(NodeFileSystem.layer),
      Effect.option,
    );
    if (Option.isNone(key) || !/^[a-f0-9]{64}$/.test(key.value.trim())) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Pair this T3 server with the Symphony host before operating it." },
        { status: 403, headers },
      );
    }
    const encoded = yield* encodeJson(body.value).pipe(Effect.option);
    if (Option.isNone(encoded)) return HttpServerResponse.empty({ status: 400, headers });
    const stamp = String(Math.floor((yield* Clock.currentTimeMillis) / 1000));
    signed["x-symphony-time"] = stamp;
    signed["x-symphony-signature"] = NodeCrypto.createHmac("sha256", key.value.trim())
      .update(stamp + "\n" + actor + "\n" + encoded.value)
      .digest("hex");
  }
  const client = yield* HttpClient.HttpClient;
  const response = yield* HttpClientRequest.put(
    `http://127.0.0.1:${port}${prefix}${resource}`,
  ).pipe(
    // The sidecar records who decided from this header; the browser cannot set it.
    HttpClientRequest.setHeaders({ ...signed, "x-operator-subject": actor }),
    HttpClientRequest.bodyJson(body.value),
    Effect.flatMap((outbound) => client.execute(outbound)),
    Effect.flatMap((result) =>
      Effect.map(result.text, (text) => ({ status: result.status, text })),
    ),
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout("15 seconds"),
    Effect.option,
  );
  if (Option.isNone(response) || ![200, 400, 403, 404].includes(response.value.status)) {
    return HttpServerResponse.empty({ status: 502, headers });
  }
  return HttpServerResponse.text(response.value.text, {
    status: response.value.status,
    contentType: "application/json",
    headers,
  });
});

const writeRoutes = HttpRouter.add("PUT", `${prefix}sidecar/*`, writeSidecar);

export const layer = Layer.mergeAll(read, writeRoutes);
