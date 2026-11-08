// ts-structural-linter.ts
// NOTE: This has a bug and needs refinement before use
// Currently gives false positives on template string interpolations

export function detectUnbalancedBraces(code: string): { balanced: boolean; message?: string } {
  let paren = 0;
  let brace = 0;
  let brack = 0;

  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inTemplateString = false;
  let templateBraceDepth = 0; // Track ${} depth in template strings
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

    // Handle template string interpolations ${...}
    if (inTemplateString) {
      if (ch === '$' && next === '{') {
        templateBraceDepth++;
        i++; // skip {
        continue;
      }
      if (templateBraceDepth > 0) {
        if (ch === '{') templateBraceDepth++;
        if (ch === '}') {
          templateBraceDepth--;
          continue;
        }
        // Inside ${}, count normally but don't affect main counts
        continue;
      }
    }

    // Handle strings
    if (!inSingleQuote && !inDoubleQuote && !inTemplateString) {
      if (ch === '"') { inDoubleQuote = true; continue; }
      if (ch === "'") { inSingleQuote = true; continue; }
      if (ch === '`') { inTemplateString = true; continue; }
    } else {
      if (inDoubleQuote && ch === '"') { inDoubleQuote = false; continue; }
      if (inSingleQuote && ch === "'") { inSingleQuote = false; continue; }
      if (inTemplateString && ch === '`') {
        inTemplateString = false;
        templateBraceDepth = 0;
        continue;
      }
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
