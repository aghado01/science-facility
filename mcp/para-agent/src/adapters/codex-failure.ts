// Only fixed diagnoses leave the adapter. Native errors may include prompts,
// URLs, account identifiers and credentials.
type Cause = "authentication" | "model" | "upgrade";

const diagnoses = {
  authentication: { code: "CODEX_AUTHENTICATION_FAILED", message: "The CLI could not authenticate. Complete interactive sign-in with this CLI and retry." },
  model: { code: "CODEX_MODEL_UNAVAILABLE", message: "The provider rejected the requested model for this session. Check the CLI version and interactive sign-in, then retry the same model." },
  upgrade: { code: "CODEX_CLIENT_UPDATE_REQUIRED", message: "The provider requires a newer CLI. Update Codex, complete interactive sign-in and retry." },
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function providerCause(envelope: Record<string, unknown>): Cause | undefined {
  const error = isObject(envelope.error) ? envelope.error : envelope;
  switch (error.code) {
    case "model_not_found":
    case "model_not_in_accessible_catalog": return "model";
    case "invalid_api_key":
    case "invalid_token":
    case "token_expired":
    case "refresh_token_expired":
    case "refresh_token_reused": return "authentication";
    case "client_version_unsupported":
    case "upgrade_required": return "upgrade";
  }
  if (envelope.status === 401) return "authentication";
  if (envelope.status === 426) return "upgrade";
  if (error.subreason === "model_not_in_accessible_catalog") return "model";
  return undefined;
}

function classify(detail: unknown): Cause | undefined {
  if (isObject(detail)) {
    const cause = providerCause(detail);
    if (cause) return cause;
    detail = isObject(detail.error) ? detail.error.message : detail.message;
  }
  if (typeof detail !== "string") return;
  const message = detail.slice(0, 16384).trim();
  // Older CLIs include the provider JSON in the status message. Newer builds
  // sometimes retain only the provider's human-readable message.
  if (/^(?:unexpected status \d{3}\b|\{)/i.test(message) && message.includes("{")) {
    try {
      const body: unknown = JSON.parse(message.slice(message.indexOf("{"), message.lastIndexOf("}") + 1));
      if (isObject(body)) {
        const cause = providerCause(body);
        if (cause) return cause;
      }
    } catch { /* An HTTP status can still be informative without a JSON body. */ }
  }
  if (/^(?:unexpected status 401\b|not (?:logged|signed) in\b|your access token could not be refreshed\b)/i.test(message)) return "authentication";
  if (/^unexpected status 426\b/i.test(message)) return "upgrade";
  if (/^The (?:'[^'\r\n]+' model is not supported when using Codex with a ChatGPT account|requested model does not exist or you do not have access to it)\.?$/i.test(message)) return "model";
  return undefined;
}

interface Frame { event: unknown }
interface Fault { code: string; message: string }

interface FailureEvidence {
  frames: Frame[];
  stderr?: Buffer;
  observedVersion?: string;
  verifiedVersions: string[];
  exitCode: number | null;
}

export function diagnoseCodexFailure(fault: Fault, evidence: FailureEvidence): Fault {
  const { frames, stderr, observedVersion, verifiedVersions, exitCode } = evidence;
  const terminal = frames.findLast(({ event }) =>
    isObject(event) && (event.type === "turn.failed" || event.type === "turn.completed"))?.event;
  let cause: Cause | undefined;
  if (isObject(terminal) && terminal.type === "turn.failed") {
    cause = classify(terminal);
  } else if (!terminal) {
    const event = frames.findLast(({ event }) => isObject(event) && event.type === "error")?.event;
    if (isObject(event)) cause = classify(event);
  }
  const diagnostics = stderr?.subarray(-16384).toString("utf8") ?? "";
  if (!cause && diagnostics && !(isObject(terminal) && terminal.type === "turn.completed")) {
    // Some startup failures have no JSONL event. Ignore unrelated log lines.
    for (const line of diagnostics.split(/\r?\n/).reverse()) {
      if (!/^error:\s/i.test(line)) continue;
      cause = classify(line.replace(/^error:\s*/i, ""));
      if (cause) break;
    }
  }
  const diagnosis = cause ? diagnoses[cause] : fault;
  const release = /^\d+\.\d+\.\d+$/;
  const version = observedVersion && /^v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(observedVersion) ? observedVersion : "";
  const compareVersions = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  const latestTested = verifiedVersions.filter(v => release.test(v)).sort(compareVersions).at(-1);
  let context = "";
  if (latestTested && release.test(version) && compareVersions(version, latestTested) < 0) {
    context += ` This CLI predates the verified ${latestTested} release.`;
  }
  if (/^(?:\S+\s+)?(?:ERROR|WARN)\s+codex_models_manager::manager: failed to load models cache: missing field\b/m.test(diagnostics)) {
    context += " The CLI also reported an incompatible local model cache.";
  }
  const exit = cause && Number.isInteger(exitCode) ? ` (exit ${exitCode})` : "";
  return { code: diagnosis.code, message: `Codex CLI${version ? " " + version : ""}${exit}: ${diagnosis.message}${context}` };
}
