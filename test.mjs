import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, generate, mergeWithNotes, renderFor, TARGETS, TARGET_DEFS } from "./lib.js";

let failures = 0;
function check(name, cond, extra = "") {
  if (!cond) { failures += 1; console.error(`✗ ${name}${extra ? "\n   " + extra : ""}`); }
  else console.log(`✓ ${name}`);
}

const dir = mkdtempSync(join(tmpdir(), "ai-context-test-"));
mkdirSync(join(dir, "src"), { recursive: true });
writeFileSync(join(dir, "package.json"), JSON.stringify({
  name: "demo", scripts: { dev: "vite", build: "vite build", test: "vitest run", lint: "eslint ." },
}));
writeFileSync(join(dir, "tsconfig.json"), "{}");
writeFileSync(join(dir, "vite.config.ts"), "export default {}");
writeFileSync(join(dir, ".prettierrc.json"), "{}");
writeFileSync(join(dir, "README.md"), "# Demo App\n\n一個示範專案，用來測試 ai-context。\n");
writeFileSync(join(dir, "src", "index.ts"), "console.log(1);\n");

const ctx = analyze(dir);
check("detects TypeScript stack", ctx.stack.some((s) => s.includes("TypeScript")));
check("detects Vite", ctx.stack.includes("Vite"));
check("detects npm scripts", ctx.commands.test === "npm run test" && ctx.commands.build === "npm run build");
check("detects prettier convention", ctx.conventions.some((c) => c.includes("Prettier")));
check("reads README overview", ctx.overview.includes("Demo App"));

const md = generate(ctx);
check("generated markdown has commands", md.includes("npm run test"));
check("generated markdown has markers", md.includes("<!-- ai-context:generated -->") && md.includes("<!-- /ai-context:generated -->"));

// 重新產生時保留使用者筆記
const withNotes = md.replace("<!-- ai-context:notes -->", "<!-- ai-context:notes -->\n\n這個專案的測試都用 vitest，不要用 jest。");
const regenerated = mergeWithNotes(withNotes, generate(analyze(dir)));
check("notes survive regeneration", regenerated.includes("不要用 jest"));
check("regeneration updates generated block", regenerated.includes("npm run test"));

// 空目錄也不該炸
const empty = mkdtempSync(join(tmpdir(), "ai-context-empty-"));
const emptyCtx = analyze(empty);
const emptyMd = generate(emptyCtx);
check("empty project still generates", emptyMd.includes("尚未偵測到"));

// targets 齊全（claude / agents / gemini / copilot / cursor）
check("five targets", TARGETS.length === 5 && TARGETS.includes(".github/copilot-instructions.md") && TARGETS.includes("GEMINI.md"));
const mdc = renderFor(".cursor/rules/ai-context.mdc", "BODY");
check("mdc gets frontmatter", mdc.startsWith("---\n") && mdc.includes("alwaysApply: true") && mdc.includes("BODY"));
check("md notes untouched", renderFor("CLAUDE.md", "BODY") === "BODY");

rmSync(dir, { recursive: true, force: true });
rmSync(empty, { recursive: true, force: true });

if (failures) { console.error(`\n${failures} test(s) failed`); process.exit(1); }
console.log("\nAll tests passed");
