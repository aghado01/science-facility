/**
 * Type definitions for the Recipe Store system
 *
 * Recipes are reusable PowerShell snippets that combine tools (rg, fd, parfor, jso, etc.)
 * into composable patterns for common tasks.
 */
/**
 * Input parameter definition for a recipe
 */
export interface RecipeInput {
    /** Parameter name (e.g., 'path', 'pattern', 'extension') */
    name: string;
    /** Data type ('string', 'number', 'boolean', 'array', 'path') */
    type: "string" | "number" | "boolean" | "array" | "path";
    /** Human-readable description */
    description: string;
    /** Whether parameter is required */
    required: boolean;
    /** Default value if not provided */
    defaultValue?: any;
    /** Example value for documentation */
    example?: string;
}
/**
 * Output definition for a recipe
 */
export interface RecipeOutput {
    /** Output format ('json', 'jsonl', 'text', 'csv', 'object') */
    format: "json" | "jsonl" | "text" | "csv" | "object";
    /** Description of what is returned */
    description: string;
    /** TypeScript type definition (optional) */
    typeDefinition?: string;
}
/**
 * Usage example for a recipe
 */
export interface RecipeExample {
    /** Description of the use case */
    description: string;
    /** Example command/invocation */
    code: string;
    /** Expected output (optional) */
    output?: string;
}
/**
 * A reusable PowerShell recipe
 */
export interface PowerShellRecipe {
    /** Unique identifier (e.g., 'find-todos-parallel') */
    id: string;
    /** Human-readable name */
    name: string;
    /** Detailed description of what the recipe does */
    description: string;
    /** PowerShell script template (may contain ${param} placeholders) */
    script: string;
    /** Tools used in the recipe (e.g., ['rg', 'parforeach', 'jso']) */
    tools: string[];
    /** Categorization tags */
    tags: string[];
    /** Input parameters */
    inputs: RecipeInput[];
    /** Output specification */
    output: RecipeOutput;
    /** Usage examples */
    examples: RecipeExample[];
    /** Whether this recipe can be composed with others */
    composable: boolean;
    /** Estimated complexity ('simple', 'moderate', 'complex') */
    complexity: "simple" | "moderate" | "complex";
    /** Author/contributor */
    author?: string;
    /** Creation timestamp */
    createdAt?: string;
    /** Last modified timestamp */
    updatedAt?: string;
    /** Usage count (for learning system) */
    usageCount?: number;
}
/**
 * Query parameters for searching recipes
 */
export interface RecipeQuery {
    /** Search by recipe ID */
    id?: string;
    /** Search by tool used */
    tool?: string;
    /** Search by tag */
    tag?: string;
    /** Full-text search in name/description */
    search?: string;
    /** Filter by complexity */
    complexity?: "simple" | "moderate" | "complex";
    /** Only return composable recipes */
    composableOnly?: boolean;
    /** Maximum number of results */
    limit?: number;
}
/**
 * Result of a recipe search
 */
export interface RecipeSearchResult {
    /** Matching recipes */
    recipes: PowerShellRecipe[];
    /** Total matches found */
    totalCount: number;
    /** Query that was executed */
    query: RecipeQuery;
}
/**
 * Pattern detected by the learning system
 */
export interface DetectedPattern {
    /** The normalized command pattern */
    pattern: string;
    /** How many times this pattern has been used */
    frequency: number;
    /** Tools involved in the pattern */
    tools: string[];
    /** Suggested recipe ID if pattern should become a recipe */
    suggestedRecipeId?: string;
    /** Confidence score (0-1) that this should be a recipe */
    confidence?: number;
}
/**
 * Usage tracking entry
 */
export interface RecipeUsageEntry {
    /** Recipe ID that was used */
    recipeId?: string;
    /** The actual command executed */
    command: string;
    /** Timestamp of execution */
    timestamp: string;
    /** Whether execution was successful */
    success: boolean;
    /** Execution time in milliseconds */
    executionTime?: number;
    /** Tools used */
    tools: string[];
}
//# sourceMappingURL=recipe-types.d.ts.map