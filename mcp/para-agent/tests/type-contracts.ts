// Compile-only checks on the concrete exports consumers see. A function may
// have a typed signature while leaking any through a nested result property.
import type { McpServer, StdioServerTransport, z } from "../src/deps.ts";
import type { infer as Infer } from "zod";
import type { assignmentReceipt } from "../src/assignment-tools.ts";
import type { readAssignment } from "../src/assignment-read.ts";
import type { Receipt } from "../src/v3/protocol.ts";
import type { ProcessNativeClient } from "../src/native-client.ts";
import type { createSchemaValidator } from "../src/schema-validator.ts";
import type { AssignmentService } from "../src/v3/service.ts";
import type { openInvestigation } from "../src/v3/reconstruction.ts";
import type { Acceptance, Header, Marker, Terminal } from "../src/v3/records.ts";
import type { transcriptV3Schema } from "../src/v3/validation.ts";

type Concrete<T> = 0 extends (1 & T) ? false : true;
type Assert<T extends true> = T;
type Native = Awaited<ReturnType<ProcessNativeClient["run"]>>;
type Request = Parameters<ProcessNativeClient["run"]>[0];
type Validator = ReturnType<typeof createSchemaValidator>;
type Reader = NonNullable<ReturnType<typeof openInvestigation>>;
type PublicReceipt = Infer<typeof assignmentReceipt>;
type ReadArgs = Parameters<typeof readAssignment>[1];

// Field names must match in both directions. Ajv and replay tests check the
// values, required fields and relationships that a key comparison cannot.
type Definitions = typeof transcriptV3Schema.$defs;
type SameKeys<A, B> = [keyof A, keyof B] extends [keyof B, keyof A] ? true : false;
export type LedgerFields = [
  Assert<SameKeys<Header, Definitions["header"]["properties"]>>,
  Assert<SameKeys<Acceptance, Definitions["acceptance"]["properties"]>>,
  Assert<SameKeys<Terminal, Definitions["terminal"]["properties"]>>,
  Assert<SameKeys<Marker, Definitions["marker"]["properties"]>>,
];

export type BoundaryChecks = [
  Assert<SameKeys<Receipt, PublicReceipt>>,
  Assert<Receipt extends PublicReceipt ? true : false>,
  Assert<PublicReceipt["status"] extends Receipt["status"] ? true : false>,
  Assert<Concrete<ReadArgs["query"]["op"]>>,
  Assert<Concrete<ReturnType<typeof readAssignment>["result"]>>,
  Assert<Concrete<typeof McpServer>>,
  Assert<Concrete<typeof StdioServerTransport>>,
  Assert<Concrete<typeof z>>,
  Assert<Concrete<Validator>>,
  Assert<Concrete<Validator["compile"]>>,
  Assert<Concrete<Request>>,
  Assert<Concrete<Request["args"]>>,
  Assert<Concrete<Native>>,
  Assert<Concrete<Native["stdout"]>>,
  Assert<Concrete<Native["prompt"]["writeCompletedAt"]>>,
  Assert<Concrete<Native["termination"]["closed"]>>,
  Assert<Concrete<Awaited<ReturnType<ProcessNativeClient["runPlan"]>>>>,
  Assert<Concrete<Awaited<ReturnType<AssignmentService["submit"]>>>>,
  Assert<Concrete<ReturnType<Reader["query"]>>>,
];
