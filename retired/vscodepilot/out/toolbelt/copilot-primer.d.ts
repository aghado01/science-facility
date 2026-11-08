/**
 * copilot-primer.ts
 *
 * Primes GitHub Copilot with awareness of available toolbelt tools
 * via a chat participant that can be invoked at session start
 *
 * Includes "secret handshake" mechanism for verification
 */
import * as vscode from "vscode";
/**
 * Secret handshake phrase embedded in tool context
 * If Copilot sees this, it should respond with the response phrase
 */
export declare const HANDSHAKE_CHALLENGE = "TOOLBELT_PROTOCOL_OMEGA";
export declare const HANDSHAKE_RESPONSE = "SYSTEMS_PRIMED_AND_OPERATIONAL";
/**
 * Get priming context for Copilot with secret handshake
 * Returns a formatted message that orients Copilot toward using toolbelt tools
 */
export declare function getPrimingContext(): string;
/**
 * Get status report response
 * Returns the Adjutant-style status readout
 */
export declare function getStatusReport(): string;
/**
 * Register the vscodepilot chat participant
 *
 * Handles commands:
 * - @vscodepilot status report - Show toolbelt status
 * - @vscodepilot prime - Load full toolbelt context
 */
export declare function registerPrimer(context: vscode.ExtensionContext): void;
//# sourceMappingURL=copilot-primer.d.ts.map