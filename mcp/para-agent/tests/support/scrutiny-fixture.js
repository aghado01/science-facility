import { ExchangeAssembler } from "../../src/assembler.js";
import { TranscriptStore } from "../../src/transcript.js";
import { completedCommit, rawSource, TEST_ADAPTER, validInvocationDescriptor } from "./fixtures.js";

export const largeResult = "BEGIN-FIND: 雪🌱 " + "PRIVATE-BULK-".repeat(8192) + "END-FIND";

// Stand in for receiver capture. Exercise the real WAL, terminal commit and receipt.
export async function commitScrutinyFixture(workspaceRoot, { handle, prompt }) {
  const store = await TranscriptStore.openWritable({ workspaceRoot, sessionId: handle.split(":")[0] });
  try {
    const call = (id, name, status) => ({
      _type: "tool_call", tool_use_id: id, tool_name: name, input: { term: "private input" }, status,
    });
    const result = (id, status, result) => ({ _type: "tool_result", tool_use_id: id, status, result });
    const records = [
      { _type: "thinking", text: "fixture thought" },
      call("ok", "read", "completed"),
      result("ok", "completed", "private success"),
      call("find.1", "find", "completed"),
      call("read.1", "read", "completed"),
      result("find.1", "failed", largeResult),
      result("read.1", "failed", { reason: "missing" }),
      call("find.2", "find", "completed"),
      result("find.2", "failed", "no match"),
      call("later", "write", "running"),
      result("later", "cancelled", "stopped"),
    ];
    return await appendScrutinyExchange(store, handle, records, prompt);
  } finally {
    await store.close();
  }
}

export async function appendScrutinyExchange(store, handle, records = [], prompt = "Inspect.") {
  const acceptance = await store.acceptExchange({
    prompt, senderParticipantId: "primary", receiverParticipantId: "para",
    conversationKey: `codex:${handle}`, adapter: TEST_ADAPTER, selectedApplicationId: "codex",
    invocationDescriptor: validInvocationDescriptor(),
  });
  const traceRef = store.traceRelativeRef(acceptance.exchange_id);
  const payload = completedCommit(acceptance, { traceRef });
  payload.records.unshift(...records.map((record, index) => ({
    ...record, record_id: `fixture-${index}`, observed_at: acceptance.accepted_at,
    source: rawSource(index + 1, traceRef),
  })));
  payload.trace.raw.frame_count = records.length + 2;
  payload.records.at(-1).source = rawSource(records.length + 1, traceRef);
  const { exchange } = await store.commitExchange(payload);
  return new ExchangeAssembler().assembleCompletedResult({
    acceptance, exchange,
    egress: {
      stage: "constructed", observed_at: exchange.exchange_end, reply_sha256: exchange.records.at(-1).content_sha256,
    },
  });
}
