/** Readiness can describe and validate probes without loading a process backend. */
export type ProbeRequest =
  | { readonly kind: "command"; readonly executable: string; readonly argv: readonly string[]; readonly probe_id: string }
  | { readonly kind: "static"; readonly probe_id: string };

export function compileProbeRequest(kind: ProbeRequest["kind"], id: string, executable: string, argv: string[]): ProbeRequest {
  return kind === "command"
    ? { kind, executable, argv: [...argv], probe_id: id }
    : { kind, probe_id: id };
}

export interface ProbeResult {
  readonly exitCode: number | null;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
}

interface Probe {
  readonly dimension: string;
  readonly request: ProbeRequest;
}

export type ProbeExecutor = (input: Probe & {
  readonly signal: AbortSignal;
  readonly maxOutputBytes: number;
}) => Promise<ProbeResult>;

export function executeProbe(executor: ProbeExecutor, probe: Probe, signal: AbortSignal, maxOutputBytes: number) {
  return executor({ dimension: probe.dimension, request: probe.request, signal, maxOutputBytes });
}
