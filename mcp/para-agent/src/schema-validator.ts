import { requireDependency } from "./node-modules.ts";

const Ajv2020 = requireDependency("ajv/dist/2020.js");
const addFormats = requireDependency("ajv-formats");

/** Each registry owns its schemas. Reading a ledger does not load the MCP server. */
export function createSchemaValidator({ ownProperties = false } = {}) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true, ownProperties });
  addFormats(ajv);
  return ajv;
}
