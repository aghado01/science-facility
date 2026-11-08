# Experimental Validation Scripts

These files were moved here because they have bugs and need refinement before use.

## Issue

The structural linter has a bug where it incorrectly counts braces inside template string interpolations like:

```typescript
`Unbalanced delimiters: { ${brace} } ( ${paren} ) [ ${brack} ]`
```

It counts the literal `{` and `}` characters in the string, even though they're not actual code delimiters.

## Files

- **structural-linter.ts** - The linter function (has false positive issues)
- **validate-structure.ts** - The validation script that was in `scripts/` (moved here)

## To Re-enable Later

1. Fix the template string interpolation bug in `structural-linter.ts`
2. Test thoroughly on all toolbelt files
3. Move `validate-structure.ts` back to `scripts/`
4. Update `package.json` to add validation hooks:
   ```json
   "scripts": {
     "validate": "ts-node scripts/validate-structure.ts",
     "precompile": "npm run validate",
     "watch": "npm run validate && tsc -watch -p ./"
   }
   ```

## Goal

The goal was to catch structural errors (missing braces, brackets, parentheses) at compile-time before TypeScript even tries to parse the files. This would provide faster feedback when editing complex files.

Good idea, just needs more work on the implementation!
