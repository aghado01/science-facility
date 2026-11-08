/**
 * Supervisor Bridge - JSON-RPC communication with CopilotWorker.ps1
 *
 * @module supervisor-bridge
 *
 * @description
 * Manages communication with the persistent PowerShell supervisor shell.
 * Provides a JSON-RPC client for fast tool calls and job dispatching.
 *
 * @architecture
 * ```
 * TypeScript Extension → VS Code PS Extension → CopilotWorker.ps1 → Job Workers
 * ```
 *
 * @features
 * - **Persistent Connection**: Single supervisor process for extension lifetime
 * - **JSON-RPC Protocol**: Standard request/response communication
 * - **Non-blocking**: All operations are async
 * - **Auto-restart**: Supervisor restarts on crash
 * - **Health Monitoring**: Periodic ping checks
 * - **UAC-safe**: Spawns via PowerShell extension to avoid elevation issues
 */
interface PingResult {
    status: string;
    timestamp: string;
    pid: number;
    uptime: number;
}
interface JobSpawnResult {
    jobId: string;
    pid: number;
    resultPath: string;
    signalPath: string;
    cancelPath: string;
    visible: boolean;
    spawnedAt: string;
}
interface RipgrepResult {
    success: boolean;
    output?: string[];
    error?: string;
}
interface FdResult {
    success: boolean;
    files?: string[];
    error?: string;
}
interface JsonlWindowResult {
    success: boolean;
    items?: any[];
    count?: number;
    error?: string;
}
interface PsLintResult {
    success: boolean;
    findings?: any[];
    count?: number;
    error?: string;
}
declare class SupervisorBridge {
    private process;
    private requestId;
    private pendingRequests;
    private isInitialized;
    private restartCount;
    private maxRestarts;
    private extensionPath;
    private workspacePath;
    /**
     * Initialize supervisor shell via PowerShell extension (UAC-safe)
     */
    initialize(extensionPath: string, workspacePath: string): Promise<void>;
    /**
     * Initialize supervisor via direct spawn (fallback method)
     */
    private initializeDirect;
    /**
     * Send JSON-RPC request to supervisor
     */
    private sendRequest;
    /**
     * Handle JSON-RPC response from supervisor
     */
    private handleResponse;
    /**
     * Handle supervisor crash
     */
    private handleCrash;
    /**
     * Test supervisor is alive
     */
    ping(): Promise<PingResult>;
    /**
     * Start parallel job (non-blocking dispatch)
     */
    startParallelJob(jobId: string, script: string, options?: any): Promise<JobSpawnResult>;
    /**
     * Execute ripgrep search
     */
    rgSearch(pattern: string, cwd: string, glob?: string): Promise<RipgrepResult>;
    /**
     * Execute fd file listing
     */
    fdList(pattern: string, cwd: string): Promise<FdResult>;
    /**
     * Read JSONL window
     */
    readJsonlWindow(filePath: string, skip?: number, take?: number): Promise<JsonlWindowResult>;
    /**
     * Run PSScriptAnalyzer
     */
    psLint(scriptPath: string): Promise<PsLintResult>;
    /**
     * Health check - returns true if supervisor is responsive
     */
    healthCheck(): Promise<boolean>;
    /**
     * Shutdown supervisor gracefully
     */
    shutdown(): Promise<void>;
    /**
     * Get supervisor status
     */
    getStatus(): {
        initialized: boolean;
        restartCount: number;
        pendingRequests: number;
    };
}
/**
 * Singleton instance of the supervisor bridge
 */
export declare const supervisorBridge: SupervisorBridge;
export {};
//# sourceMappingURL=supervisor-bridge.d.ts.map