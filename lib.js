// ai-context — 掃描專案、產生 AI 助手設定檔的核心邏輯（無 CLI 依賴，方便測試）。

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, relative } from "node:path";

const IGNORE = new Set(["node_modules", ".git", "dist", "build", ".next", ".venv", "venv", "__pycache__", "target", ".cache", "coverage"]);

const LANG_BY_EXT = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript",
  ".mjs": "JavaScript", ".cjs": "JavaScript", ".py": "Python", ".go": "Go",
  ".rs": "Rust", ".java": "Java", ".kt": "Kotlin", ".swift": "Swift",
  ".rb": "Ruby", ".php": "PHP", ".cs": "C#", ".c": "C", ".cpp": "C++",
  ".vue": "Vue", ".svelte": "Svelte", ".sql": "SQL", ".sh": "Shell",
};

export function walk(dir, root = dir, depth = 0, out = []) {
  if (depth > 4) return out;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".github" && !entry.name.includes("rc")) continue;
    if (IGNORE.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, root, depth + 1, out);
    else out.push(relative(root, full));
  }
  return out;
}

export function analyze(root) {
  const files = walk(root);
  const ctx = { root, languages: {}, commands: {}, stack: [], conventions: [], overview: "" };

  for (const f of files) {
    const lang = LANG_BY_EXT[extname(f).toLowerCase()];
    if (lang) ctx.languages[lang] = (ctx.languages[lang] || 0) + 1;
  }

  const has = (...names) => names.some((n) => existsSync(join(root, n)));
  const read = (name) => {
    try { return readFileSync(join(root, name), "utf8"); } catch { return ""; }
  };

  if (has("package.json")) {
    try {
      const pkg = JSON.parse(read("package.json"));
      for (const key of ["dev", "build", "test", "lint"]) {
        if (pkg.scripts?.[key]) ctx.commands[key] = `npm ${key === "dev" ? "run dev" : "run " + key}`;
      }
      if (pkg.scripts?.start) ctx.commands.start = "npm start";
      ctx.stack.push(`Node.js${pkg.engines?.node ? ` (${pkg.engines.node})` : ""}`);
    } catch { /* 壞掉的 package.json 就不猜 */ }
  }
  if (has("tsconfig.json")) ctx.stack.push("TypeScript");
  if (has("vite.config.ts", "vite.config.js")) ctx.stack.push("Vite");
  if (has("next.config.js", "next.config.mjs", "next.config.ts")) ctx.stack.push("Next.js");
  if (has("nuxt.config.ts", "nuxt.config.js")) ctx.stack.push("Nuxt");
  if (has("svelte.config.js")) ctx.stack.push("Svelte");
  if (has("tailwind.config.js", "tailwind.config.ts")) ctx.stack.push("Tailwind CSS");
  if (has("manage.py")) { ctx.stack.push("Django"); ctx.commands.test = ctx.commands.test || "python manage.py test"; }
  if (has("pyproject.toml")) {
    ctx.stack.push("Python (pyproject.toml)");
    const py = read("pyproject.toml");
    if (/\[tool\.pytest/.test(py) || has("tests")) ctx.commands.test = ctx.commands.test || "pytest";
    if (/\[tool\.ruff\]/.test(py)) ctx.conventions.push("Lint / format：ruff");
    if (/\[tool\.black\]/.test(py)) ctx.conventions.push("Format：black");
  } else if (has("requirements.txt")) {
    ctx.stack.push("Python (requirements.txt)");
    if (read("requirements.txt").includes("pytest")) ctx.commands.test = ctx.commands.test || "pytest";
  }
  if (has("go.mod")) { ctx.stack.push("Go"); ctx.commands.test = "go test ./..."; ctx.commands.build = "go build ./..."; }
  if (has("Cargo.toml")) { ctx.stack.push("Rust"); ctx.commands.test = "cargo test"; ctx.commands.build = "cargo build"; }
  if (has("Makefile")) ctx.commands.run = "make";
  if (has("Gemfile")) ctx.stack.push("Ruby (Bundler)");
  if (has("pom.xml")) { ctx.stack.push("Java (Maven)"); ctx.commands.test = "mvn test"; }
  if (has("build.gradle", "build.gradle.kts")) { ctx.stack.push("Java/Kotlin (Gradle)"); ctx.commands.test = "gradle test"; }

  if (has(".prettierrc", ".prettierrc.json", ".prettierrc.yml", "prettier.config.js", "prettier.config.mjs")) ctx.conventions.push("Format：Prettier");
  if (has(".eslintrc", ".eslintrc.json", ".eslintrc.js", ".eslintrc.yml", "eslint.config.js", "eslint.config.mjs")) ctx.conventions.push("Lint：ESLint");
  if (has(".editorconfig")) ctx.conventions.push("縮排與編碼請遵循 .editorconfig");

  const langs = Object.entries(ctx.languages).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l);
  if (langs.length) ctx.stack.unshift(langs.join(" / "));

  const readme = read("README.md");
  if (readme) {
    const heading = readme.match(/^#\s+(.+)$/m);
    const para = readme.split(/\n\s*\n/).find((p) => p.trim() && !p.startsWith("#") && !p.startsWith("!["))?.trim();
    if (heading) ctx.overview = heading[1].trim();
    if (para) ctx.overview = ctx.overview ? `${ctx.overview} — ${para.split("\n")[0]}` : para.split("\n")[0];
  }
  ctx.overview = ctx.overview.slice(0, 200);
  return ctx;
}

const MARKER_START = "<!-- ai-context:generated -->";
const MARKER_END = "<!-- /ai-context:generated -->";
const NOTES_START = "<!-- ai-context:notes -->";
const NOTES_END = "<!-- /ai-context:notes -->";

export function generate(ctx) {
  const lines = [];
  lines.push(`# ${ctx.overview || "Project guide for AI assistants"}`, "");
  lines.push(MARKER_START, `<!-- 由 ai-context 產生。重新產生：npx github:ilovecat1005/ai-context -->`, "");
  lines.push("## 常用指令", "");
  const cmds = Object.entries(ctx.commands);
  if (cmds.length) for (const [name, cmd] of cmds) lines.push(`- **${name}**：\`${cmd}\``);
  else lines.push("（尚未偵測到 build / test 指令，請自行補充）");
  lines.push("");
  if (ctx.stack.length) { lines.push("## 技術堆疊", "", ...ctx.stack.map((s) => `- ${s}`), ""); }
  if (ctx.conventions.length) { lines.push("## 慣例", "", ...ctx.conventions.map((s) => `- ${s}`), ""); }
  lines.push(MARKER_END, "");
  lines.push(NOTES_START, "", "<!-- 在下面寫給 AI 助手的補充說明，重新產生時這段會被保留 -->", "", NOTES_END, "");
  return lines.join("\n");
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = text.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

// 檢查一組標記是否完整。沒有標記回傳 null；標記損壞時丟出錯誤，
// 呼叫端必須停止寫入，避免覆蓋使用者手寫的內容。
function findMarkerPair(text, startMarker, endMarker, label) {
  const startCount = countOccurrences(text, startMarker);
  const endCount = countOccurrences(text, endMarker);
  if (startCount === 0 && endCount === 0) return null;
  if (startCount !== 1 || endCount !== 1) {
    throw new Error(
      `標記損壞：${label} 標記應恰好出現一組，實際開始標記 ${startCount} 個、結束標記 ${endCount} 個`,
    );
  }
  const startIndex = text.indexOf(startMarker);
  const endIndex = text.indexOf(endMarker);
  if (endIndex < startIndex) {
    throw new Error(`標記損壞：${label} 結束標記出現在開始標記之前`);
  }
  return { startIndex, endIndex };
}

// 重新產生時保留使用者手寫的內容：
// - 已有完整的 generated 標記：只替換標記之間的內容，標記前、標記後
//   與 notes 區塊逐字保留。
// - 檔案存在但沒有 generated 標記：保留全文，把產生的區塊加在最後面。
// - 標記只有一半、順序錯誤或出現兩組以上：丟出錯誤，不產生新內容。
export function mergeWithNotes(existing, generated) {
  if (!existing) return generated;

  const generatedPair = findMarkerPair(generated, MARKER_START, MARKER_END, "generated");
  if (!generatedPair) throw new Error("標記損壞：產生的內容缺少 generated 標記");

  const existingPair = findMarkerPair(existing, MARKER_START, MARKER_END, "generated");
  const existingNotesPair = findMarkerPair(existing, NOTES_START, NOTES_END, "notes");

  if (existingPair) {
    const generatedInner = generated.slice(
      generatedPair.startIndex + MARKER_START.length,
      generatedPair.endIndex,
    );
    return (
      existing.slice(0, existingPair.startIndex + MARKER_START.length) +
      generatedInner +
      existing.slice(existingPair.endIndex)
    );
  }

  // 沒有 generated 標記：原文當作前綴原樣保留，產生的區塊加在最後面。
  // 已經有 notes 區塊時只加 generated 區塊，避免出現兩組 notes 標記。
  const appendedBlock = existingNotesPair
    ? `${generated.slice(generatedPair.startIndex, generatedPair.endIndex + MARKER_END.length)}\n`
    : generated.slice(generatedPair.startIndex);
  const separator = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  return existing + separator + appendedBlock;
}

export const TARGET_DEFS = [
  { key: "claude", path: "CLAUDE.md" },
  { key: "agents", path: "AGENTS.md" },
  { key: "gemini", path: "GEMINI.md" },
  { key: "copilot", path: ".github/copilot-instructions.md" },
  { key: "cursor", path: ".cursor/rules/ai-context.mdc" },
];
export const TARGETS = TARGET_DEFS.map((t) => t.path);

// Cursor 的 .mdc 需要 frontmatter；其他目標原樣輸出。
export function renderFor(path, body) {
  if (path.endsWith(".mdc")) {
    return `---\ndescription: 專案指引（由 ai-context 產生）\nglobs: \nalwaysApply: true\n---\n\n${body}`;
  }
  return body;
}
export { MARKER_START, MARKER_END, NOTES_START, NOTES_END };
export function fileSize(p) { return statSync(p).size; }
