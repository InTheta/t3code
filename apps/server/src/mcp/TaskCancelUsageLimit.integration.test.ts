import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ThreadId,
  type OrchestrationV2DomainEvent,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import { ClaudeProviderCapabilities } from "../orchestration-v2/Adapters/ClaudeAdapter.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EffectWorker from "../orchestration-v2/EffectWorker.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { descriptorOf } from "../peer/PeerLinks.testkit.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";

it.effect("replays a manual model replacement against the exact usage-limited child run", () =>
  Effect.gen(function* () {
    const driver = ProviderDriverKind.make("claudeAgent");
    const instanceId = ProviderInstanceId.make("claudeAgent");
    const modelSelection = { instanceId, model: "claude-test" };
    const cwd = yield* checkpointWorkspace("task-cancel-usage-limit");
    const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
    const replacementDriver = ProviderDriverKind.make("codex");
    const replacementInstance = ProviderInstanceId.make("codex-quota-replacement");
    const replacementModel = { instanceId: replacementInstance, model: "codex-test-replacement" };
    const adapter = McpToolkitSupport.makeScriptedProviderAdapter({
      ...modelSelection,
      driver,
      cwd,
      turns,
      capabilities: ClaudeProviderCapabilities,
    });
    const codex = McpToolkitSupport.makeScriptedProviderAdapter({
      ...replacementModel,
      driver: replacementDriver,
      cwd,
      turns,
      capabilities: CodexProviderCapabilities,
    });
    // The scripted adapter keys threads by app thread alone. A second provider
    // must have a distinct thread for the context handoff.
    const replacementAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
      ...codex,
      openSession: (input) =>
        codex.openSession(input).pipe(
          Effect.map((session) => ({
            ...session,
            ensureThread: (request) =>
              session.ensureThread(request).pipe(
                Effect.map((thread) => ({
                  ...thread,
                  id: ProviderThreadId.make(`codex:${thread.id}`),
                })),
              ),
          })),
        ),
    };
    const environmentId = EnvironmentId.make("environment:task-cancel-limit");
    const layerTest = OrchestratorMcpService.layer.pipe(
      Layer.provideMerge(
        McpToolkitSupport.makeMcpTestBaseLayer({
          name: "task-cancel-usage-limit",
          adapterRegistry: ProviderAdapterRegistry.layerFromAdapters([adapter, replacementAdapter]),
          settings: {
            providerInstances: {
              [instanceId]: { driver, enabled: true },
              [replacementInstance]: { driver: replacementDriver, enabled: true },
            },
          },
          environmentDescriptor: descriptorOf(environmentId, "Task Cancel Limit"),
        }),
      ),
    );
    yield* Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const service = yield* OrchestratorMcpService.OrchestratorMcpService;
      const eventSink = yield* EventSink.EventSinkV2;
      const parentThreadId = ThreadId.make("thread:task-cancel-limit-parent");
      // Read the cursor before forking: provider events offered right after a watch can
      // commit before a live-tail subscriber has read its starting sequence.
      const watch = (predicate: (event: OrchestrationV2DomainEvent) => boolean) =>
        eventSink.latestSequence().pipe(
          Effect.flatMap((afterSequence) =>
            eventSink.stream({ afterSequence }).pipe(
              Stream.map((stored) => stored.event),
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runDrain,
              Effect.forkScoped,
            ),
          ),
        );
      const turnRunning = () =>
        watch(
          (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
        );
      yield* orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make("create-parent"),
        threadId: parentThreadId,
        projectId: ProjectId.make("project:task-cancel-limit"),
        title: "Parent",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: cwd,
        createdBy: "user",
        creationSource: "web",
      });
      const parentRunning = yield* turnRunning();
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("start-parent"),
        threadId: parentThreadId,
        messageId: MessageId.make("message:start-parent"),
        text: "Delegate a review",
        attachments: [],
        dispatchMode: { type: "start_immediately" },
        createdBy: "user",
        creationSource: "web",
      });
      yield* worker.drain();
      yield* Fiber.join(parentRunning);

      const parentRun = (yield* orchestrator.getThreadProjection(parentThreadId)).runs[0]!;
      const childRunning = yield* turnRunning();
      yield* orchestrator.dispatch({
        type: "delegated_task.request",
        commandId: CommandId.make("delegate"),
        parentThreadId,
        parentRunId: parentRun.id,
        parentNodeId: parentRun.rootNodeId!,
        task: "Review the change",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        completionWake: "always",
        createdBy: "agent",
        creationSource: "mcp",
      });
      yield* worker.drain();
      yield* Fiber.join(childRunning);
      const task = (yield* orchestrator.getThreadProjection(parentThreadId)).subagents[0]!;
      const childThreadId = task.childThreadId!;
      const child = turns.find((entry) => entry.turn.threadId === childThreadId)!;
      const childTurn = (yield* orchestrator.getThreadProjection(childThreadId)).providerTurns[0]!;

      const scope: McpInvocationScope = {
        environmentId,
        requestNamespace: "provider-session:task-cancel-limit",
        thread: {
          threadId: parentThreadId,
          providerSessionId: "provider-session:task-cancel-limit",
          providerInstanceId: instanceId,
        },
        client: undefined,
        capabilities: new Set(["orchestration"]),
        issuedAt: 1,
      };
      const now = yield* DateTime.now;
      const childFailed = yield* watch(
        (event) =>
          event.type === "run.updated" &&
          event.payload.id === child.turn.runId &&
          event.payload.status === "failed",
      );
      yield* Effect.forEach(
        [
          {
            type: "provider_turn.updated",
            driver,
            providerTurn: { ...childTurn, status: "failed", completedAt: now },
          },
          {
            type: "turn.terminal",
            driver,
            providerThreadId: childTurn.providerThreadId,
            providerTurnId: childTurn.id,
            runOrdinal: child.turn.runOrdinal,
            failureItemOrdinal: 1,
            status: "failed",
            failure: {
              class: "usage_limit",
              message: "Claude usage limit reached.",
              code: null,
              retryable: null,
              resetAt: DateTime.formatIso(DateTime.add(now, { minutes: 1 })),
            },
            threadDisposition: "reusable",
          },
        ] satisfies ReadonlyArray<ProviderAdapter.ProviderAdapterEvent>,
        (event) => Queue.offer(child.events, event),
        { discard: true },
      );
      yield* Fiber.join(childFailed);
      yield* worker.drain();

      const failedThread = yield* service.readThread(scope, { threadId: childThreadId });
      assert.equal(failedThread.thread.latestRunId, child.turn.runId);
      assert.equal(failedThread.thread.latestRunFailureClass, "usage_limit");

      const threadManagement = yield* ThreadManagementService.ThreadManagementService;
      const dispatch = threadManagement.sendToThread({
        projectId: failedThread.thread.projectId,
        threadId: childThreadId,
        commandId: CommandId.make("approved:quota-replacement"),
        messageId: MessageId.make("approved:quota-replacement"),
        manualContinuationOfRunId: child.turn.runId,
        modelSelection: replacementModel,
        text: "",
        attachments: [],
        mode: "auto",
        createdBy: "user",
        creationSource: "mcp",
      });
      const first = yield* dispatch;
      // Drop the first response and repeat the same approved command.
      const replay = yield* dispatch;
      assert.equal(first.delivery, "started");
      assert.notEqual(first.run.id, child.turn.runId);
      assert.equal(first.run.id, replay.run.id);
      assert.equal(replay.run.threadId, childThreadId);
      assert.equal(replay.run.manualContinuationOfRunId, child.turn.runId);
      assert.deepEqual(replay.run.modelSelection, replacementModel);
      yield* worker.drain();
      const replacementTurns = turns.filter(({ turn }) => turn.runId === replay.run.id);
      const replacementProjection = yield* orchestrator.getThreadProjection(childThreadId);
      assert.lengthOf(replacementTurns, 1);
      const replacement = replacementTurns[0]!.turn;
      assert.equal(replacement.threadId, childThreadId);
      assert.equal(replacement.providerThread.providerInstanceId, replacementInstance);
      assert.notEqual(replacement.providerThread.id, child.turn.providerThread.id);
      assert.lengthOf(replacementProjection.runs, 2);
      const recovered = yield* service.readThread(scope, { threadId: childThreadId });
      assert.equal(recovered.thread.latestRunId, replay.run.id);
      assert.deepEqual(recovered.thread.latestRunContinuation, {
        sourceRunId: child.turn.runId,
        commandMessageId: "approved:quota-replacement",
        providerInstanceId: replacementInstance,
        model: replacementModel.model,
      });
      assert.ok(
        replacementProjection.contextHandoffs.some(
          (handoff) =>
            handoff.fromProviderThreadIds.includes(child.turn.providerThread.id) &&
            handoff.toProviderThreadId === replacement.providerThread.id,
        ),
      );
    }).pipe(Effect.provide(layerTest));
  }),
);
