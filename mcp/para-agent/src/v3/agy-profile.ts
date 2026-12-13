import { agyArgs, agyObservation, AGY_MODEL, AGY_PROFILE, AGY_VERSION } from "./agy.ts";
import { packetProfile } from "./packet-profile.ts";
import type { Adapter } from "./protocol.ts";

/** A new AGY conversation for every packet. No native reservation or resume. */
export function deferredAgyProfile(root: string, executable: string): Adapter {
  let profile: Adapter | undefined;
  const get = () => profile ??= packetProfile(root, executable, {
    application: "agy", profile: AGY_PROFILE, directory: "agy-packet", model: AGY_MODEL, version: AGY_VERSION,
    prepare: a => ({ args: agyArgs(), observe: run => agyObservation(a, run) }),
  });
  return {
    ready: intent => get().ready(intent),
    run: (acceptance, signal) => get().run(acceptance, signal),
  };
}
