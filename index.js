#!/usr/bin/env node
// ai-context — 掃描專案，產生並同步 CLAUDE.md / AGENTS.md / GEMINI.md / copilot-instructions / Cursor rules。
// 用法：npx github:ilovecat1005/ai-context [目錄] [--check] [--dry] [--only=claude,agents,gemini,copilot,cursor]

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { analyze, generate, mergeWithNotes, renderFor, TARGET_DEFS } from "./lib.js";

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith("-"));
const positional = args.find((a) => !a.startsWith("-")) || ".";
const root = resolve(positional);

const want = (key) => {
  const only = flags.find((f) => f.startsWith("--only="));
  if (!only) return true;
  return only.slice(7).split(",").includes(key);
};

if (flags.includes("--help") || flags.includes("-h")) {
  console.log(`ai-context — 產生 AI 助手設定檔

用法：
  npx github:ilovecat1005/ai-context [目錄]     產生 / 更新設定檔（預設：當前目錄）
  --check     檢查設定檔是否為最新，過期時 exit 1（適合 CI）
  --dry       只印出內容，不寫檔
  --only=     只處理部分目標：claude,agents,gemini,copilot,cursor`);
  process.exit(0);
}

if (!existsSync(root)) {
  console.error(`找不到目錄：${root}`);
  process.exit(1);
}

const ctx = analyze(root);
const generated = generate(ctx);
const targets = TARGET_DEFS.filter((t) => want(t.key));

if (flags.includes("--dry")) {
  for (const t of targets) {
    console.log(`\n===== ${t.path} =====\n`);
    console.log(renderFor(t.path, generated));
  }
  process.exit(0);
}

let stale = false;
for (const t of targets) {
  const path = join(root, t.path);
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const merged = renderFor(t.path, mergeWithNotes(existing, generated));
  if (existing === merged) {
    console.log(`  = ${t.path}（已是最新）`);
    continue;
  }
  stale = true;
  if (flags.includes("--check")) {
    console.log(`  ! ${t.path} 內容過期，重新執行 npx github:ilovecat1005/ai-context 更新`);
    continue;
  }
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, merged);
  console.log(`  ✓ ${t.path}${existing ? "（已更新，notes 區塊保留）" : "（已建立）"}`);
}

const detected = [
  ctx.stack.slice(0, 3).join(" · "),
  Object.keys(ctx.commands).length ? Object.entries(ctx.commands).map(([k, v]) => `${k}: ${v}`).join(" · ") : null,
].filter(Boolean);

console.log(`\n掃描 ${positional}：${detected.join("\n") || "沒有偵測到明顯的技術堆疊"}`);

if (flags.includes("--check") && stale) process.exit(1);
