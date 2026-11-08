#!/usr/bin/env node
/**
 * Pre-compilation structural validator
 * Checks TypeScript files for balanced braces, brackets, and parentheses
 * before the TypeScript compiler runs.
 *
 * NOTE: Currently disabled due to false positives with template string interpolations.
 * Needs refinement before production use.
 */

import * as fs from 'fs';
import * as path from 'path';

// Inline the detectUnbalancedBraces function so this script is standalone
function detectUnbalancedBraces(code: string): { balanced: boolean; message?: string } {
  let paren = 0;
  let brace = 0;
  let brack = 0;

  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inTemplateString = false;
  let inBlockComment = false;
  let inLineComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const prev = i > 0 ? code[i-1] : '';
    const next = i < code.length - 1 ? code[i+1] : '';

    // Skip escaped characters
    if (prev === '\\') continue;

    // Handle comments
    if (!inSingleQuote && !inDoubleQuote && !inTemplateString) {
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++; // skip next
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++; // skip next
        continue;
      }
      if (inBlockComment && ch === '*' && next === '/') {
        inBlockComment = false;
        i++; // skip next
        continue;
      }
      if (inLineComment && ch === '\n') {
        inLineComment = false;
        continue;
      }
    }

    // Skip everything in comments
    if (inLineComment || inBlockComment) continue;

    // Handle strings
    if (!inSingleQuote && !inDoubleQuote && !inTemplateString) {
      if (ch === '"') { inDoubleQuote = true; continue; }
      if (ch === "'") { inSingleQuote = true; continue; }
      if (ch === '`') { inTemplateString = true; continue; }
    } else {
      if (inDoubleQuote && ch === '"') { inDoubleQuote = false; continue; }
      if (inSingleQuote && ch === "'") { inSingleQuote = false; continue; }
      if (inTemplateString && ch === '`') { inTemplateString = false; continue; }
      // Inside string, skip delimiter counting
      continue;
    }

    // Count delimiters (only outside strings/comments)
    switch (ch) {
      case '(': paren++; break;
      case ')': paren--; break;
      case '{': brace++; break;
      case '}': brace--; break;
      case '[': brack++; break;
      case ']': brack--; break;
    }
  }

  const unbalanced = paren !== 0 || brace !== 0 || brack !== 0;
  const unterminatedString = inSingleQuote || inDoubleQuote || inTemplateString;

  if (unbalanced) {
    return {
      balanced: false,
      message: `Unbalanced delimiters: { ${brace} } ( ${paren} ) [ ${brack} ]`
    };
  }

  if (unterminatedString) {
    return {
      balanced: false,
      message: "Unterminated string literal"
    };
  }

  return { balanced: true };
}

// Main validation logic
const srcDir = path.join(__dirname, '..', 'src');

const filesToValidate = [
  'src/extension.ts',
  'src/toolbelt/copilot-toolbelt.ts',
  'src/toolbelt/jso-blackbelt.ts',
  'src/toolbelt/power-tools.ts',
  'src/toolbelt/safe-shell.ts',
  'src/toolbelt/tool-ready.ts'
];

console.log('🔍 Running structural validation...\n');

let hasErrors = false;

for (const file of filesToValidate) {
  const filePath = path.join(__dirname, '..', file);

  if (!fs.existsSync(filePath)) {
    console.log(`⏭️  Skipped (not found): ${file}`);
    continue;
  }

  try {
    const sourceCode = fs.readFileSync(filePath, 'utf8');
    const result = detectUnbalancedBraces(sourceCode);

    if (!result.balanced) {
      console.error(`❌ ${file}`);
      console.error(`   ${result.message}\n`);
      hasErrors = true;
    } else {
      console.log(`✅ ${file}`);
    }
  } catch (error: any) {
    console.error(`⚠️  Error reading ${file}: ${error.message}`);
    hasErrors = true;
  }
}

console.log('\n' + '='.repeat(60));

if (hasErrors) {
  console.error('❌ Structural validation FAILED');
  console.error('   Fix the errors above before compiling.\n');
  process.exit(1);
} else {
  console.log('✅ Structural validation PASSED');
  console.log('   Proceeding with TypeScript compilation...\n');
  process.exit(0);
}
