import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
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

// --- 資料遺失修正：手寫內容、標記外內容與損壞標記 ---
const GEN_START = "<!-- ai-context:generated -->";
const GEN_END = "<!-- /ai-context:generated -->";
const NOTES_START = "<!-- ai-context:notes -->";
const NOTES_END = "<!-- /ai-context:notes -->";

const handwritten = "# 我手寫的指引\n\n這段是人寫的，重新產生時不能消失。";
const appended = mergeWithNotes(handwritten, md);
check("handwritten file without markers is preserved", appended.startsWith(handwritten));
check("generated block is appended to handwritten file", appended.includes(GEN_START) && appended.includes(GEN_END));

const withOutside = [
  "標記前手寫",
  GEN_START,
  "舊的產生內容",
  GEN_END,
  "標記後手寫",
  NOTES_START,
  "我的筆記",
  NOTES_END,
  "結尾手寫",
  "",
].join("\n");
const mergedOutside = mergeWithNotes(withOutside, md);
check("text before generated markers is preserved", mergedOutside.startsWith("標記前手寫\n"));
check("text after generated markers is preserved", mergedOutside.includes("標記後手寫") && mergedOutside.includes("結尾手寫"));
check("notes block is preserved with outside text", mergedOutside.includes("我的筆記"));
check("old generated content is replaced", !mergedOutside.includes("舊的產生內容") && mergedOutside.includes("npm run test"));

function throwsOnMerge(existing) {
  try { mergeWithNotes(existing, md); return false; } catch { return true; }
}
check("half generated marker is rejected", throwsOnMerge(`手寫\n${GEN_START}\n沒有結尾標記\n`));
check("lone generated end marker is rejected", throwsOnMerge(`手寫\n${GEN_END}\n`));
check("two generated marker groups are rejected", throwsOnMerge(`${GEN_START}\n甲\n${GEN_END}\n${GEN_START}\n乙\n${GEN_END}\n`));
check("reversed generated markers are rejected", throwsOnMerge(`${GEN_END}\n甲\n${GEN_START}\n`));
check("half notes marker is rejected", throwsOnMerge(`${GEN_START}\n甲\n${GEN_END}\n${NOTES_START}\n沒有結尾標記\n`));

// CLI 整合測試
const cliPath = new URL("./index.js", import.meta.url).pathname;
function runCli(projectDir, ...extraArgs) {
  return spawnSync(process.execPath, [cliPath, projectDir, ...extraArgs], { encoding: "utf8" });
}
function makeProject(prefix) {
  const project = mkdtempSync(join(tmpdir(), prefix));
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "demo", scripts: { test: "vitest run" } }));
  writeFileSync(join(project, "README.md"), "# Demo App\n\n示範專案。\n");
  return project;
}
function listBakFiles(project) {
  const found = [];
  const visit = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.name.includes(".bak")) found.push(full.slice(project.length + 1));
    }
  };
  visit(project);
  return found.sort();
}

// 五種目標檔案：手寫且沒有標記時，原文每個位元組都要還在
const fiveProject = makeProject("ai-context-five-");
const originals = new Map();
for (const [index, target] of TARGET_DEFS.entries()) {
  const original = index === 0
    ? `# 手寫 ${target.path}\r\n\r\n第一行\r\n第二行（沒有結尾換行）`
    : `# 手寫 ${target.path}\n\n這是 ${target.key} 的手寫內容。\n`;
  const full = join(fiveProject, target.path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, original);
  originals.set(target.path, original);
}
const fiveRun = runCli(fiveProject);
check("CLI succeeds on five handwritten targets", fiveRun.status === 0, fiveRun.stderr);
for (const target of TARGET_DEFS) {
  const content = readFileSync(join(fiveProject, target.path), "utf8");
  check(`${target.path} keeps handwritten bytes`, content.startsWith(originals.get(target.path)));
  check(`${target.path} receives generated block`, content.includes(GEN_START) && content.includes(GEN_END));
  const bakPath = join(fiveProject, `${target.path}.bak`);
  check(`${target.path} backup keeps original bytes`, existsSync(bakPath) && readFileSync(bakPath, "utf8") === originals.get(target.path));
}
const afterFirstRun = new Map(TARGET_DEFS.map((t) => [t.path, readFileSync(join(fiveProject, t.path), "utf8")]));
const bakAfterFirstRun = listBakFiles(fiveProject);
const secondRun = runCli(fiveProject);
check("second CLI run succeeds", secondRun.status === 0, secondRun.stderr);
check(
  "second CLI run changes no target file",
  TARGET_DEFS.every((t) => readFileSync(join(fiveProject, t.path), "utf8") === afterFirstRun.get(t.path)),
);
check("second CLI run creates no new backup", JSON.stringify(listBakFiles(fiveProject)) === JSON.stringify(bakAfterFirstRun));

// 標記損壞：不寫入任何檔案、以非 0 結束
const damagedProject = makeProject("ai-context-damaged-");
const damagedOriginal = `# 手寫\n\n${GEN_START}\n標記只有一半\n`;
writeFileSync(join(damagedProject, "CLAUDE.md"), damagedOriginal);
const damagedRun = runCli(damagedProject, "--only=claude,agents");
check("damaged markers exit non-zero", damagedRun.status !== 0);
check("damaged markers explain the problem", `${damagedRun.stdout}\n${damagedRun.stderr}`.includes("標記"));
check("damaged file is unchanged", readFileSync(join(damagedProject, "CLAUDE.md"), "utf8") === damagedOriginal);
check("damaged markers block other writes", !existsSync(join(damagedProject, "AGENTS.md")));

// --dry-run：只列會改動的檔案與內容，不寫檔、不備份
const dryProject = makeProject("ai-context-dry-");
const dryOriginal = "# 手寫指引\n\n不要在 dry-run 時被改掉。\n";
writeFileSync(join(dryProject, "CLAUDE.md"), dryOriginal);
const dryRun = runCli(dryProject, "--dry-run", "--only=claude");
check("dry-run succeeds", dryRun.status === 0, dryRun.stderr);
check("dry-run lists changed file and content", dryRun.stdout.includes("CLAUDE.md") && dryRun.stdout.includes("不要在 dry-run 時被改掉") && dryRun.stdout.includes(GEN_START));
check("dry-run writes nothing", readFileSync(join(dryProject, "CLAUDE.md"), "utf8") === dryOriginal);
check("dry-run creates no backup", listBakFiles(dryProject).length === 0);

// 已有 .bak 時改用帶時間的檔名，舊備份不被覆蓋
const bakProject = makeProject("ai-context-bak-");
const bakOriginal = "# 手寫指引\n\n備份測試。\n";
writeFileSync(join(bakProject, "CLAUDE.md"), bakOriginal);
writeFileSync(join(bakProject, "CLAUDE.md.bak"), "舊備份，不能覆蓋");
const bakRun = runCli(bakProject, "--only=claude");
check("backup collision run succeeds", bakRun.status === 0, bakRun.stderr);
check("existing backup is not overwritten", readFileSync(join(bakProject, "CLAUDE.md.bak"), "utf8") === "舊備份，不能覆蓋");
const timestampedBak = listBakFiles(bakProject).filter((name) => name.startsWith("CLAUDE.md.bak-"));
check(
  "timestamped backup keeps original bytes",
  timestampedBak.length === 1 && readFileSync(join(bakProject, timestampedBak[0]), "utf8") === bakOriginal,
);

rmSync(fiveProject, { recursive: true, force: true });
rmSync(damagedProject, { recursive: true, force: true });
rmSync(dryProject, { recursive: true, force: true });
rmSync(bakProject, { recursive: true, force: true });
rmSync(dir, { recursive: true, force: true });
rmSync(empty, { recursive: true, force: true });

if (failures) { console.error(`\n${failures} test(s) failed`); process.exit(1); }
console.log("\nAll tests passed");
