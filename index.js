#!/usr/bin/env node
// ai-context — 掃描專案，產生並同步 CLAUDE.md / AGENTS.md / GEMINI.md / copilot-instructions / Cursor rules。
// 用法：npx github:ilovecat1005/ai-context [目錄] [--check] [--dry-run] [--only=claude,agents,gemini,copilot,cursor]

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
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
  --dry-run   只列出會改動的檔案與內容，不寫檔（--dry 為舊寫法，同義）
  --only=     只處理部分目標：claude,agents,gemini,copilot,cursor

既有檔案的手寫內容會保留：已有 generated 標記時只換標記之間的內容，
沒有標記時把產生的區塊加在最後面。改動既有檔案前會先備份成 .bak。
標記損壞時不寫入任何檔案，並以非 0 狀態碼結束。`);
  process.exit(0);
}

if (!existsSync(root)) {
  console.error(`找不到目錄：${root}`);
  process.exit(1);
}

const ctx = analyze(root);
const generated = generate(ctx);
const targets = TARGET_DEFS.filter((t) => want(t.key));
const dryRun = flags.includes("--dry-run") || flags.includes("--dry");
const checkOnly = flags.includes("--check");

// 先把每個目標的新內容都算好。任何一個檔案的標記損壞，就整批不寫，
// 避免只更新一半、或把手寫內容覆蓋掉。
const plans = [];
const errors = [];
for (const t of targets) {
  const path = join(root, t.path);
  const fileExists = existsSync(path);
  const existing = fileExists ? readFileSync(path, "utf8") : "";
  try {
    const merged = !fileExists || existing === ""
      ? renderFor(t.path, generated)
      : mergeWithNotes(existing, generated);
    plans.push({ target: t, path, fileExists, existing, merged, changed: existing !== merged });
  } catch (error) {
    errors.push(`${t.path}：${error.message}`);
  }
}

if (errors.length) {
  for (const message of errors) console.error(`✗ ${message}`);
  console.error("標記損壞，未寫入任何檔案。請先修好標記，或移除損壞的標記後再執行。");
  process.exit(1);
}

if (dryRun) {
  const changedPlans = plans.filter((plan) => plan.changed);
  if (!changedPlans.length) console.log("沒有檔案需要改動。");
  for (const plan of changedPlans) {
    console.log(`\n===== ${plan.target.path} =====\n`);
    console.log(plan.merged);
  }
  process.exit(0);
}

function backupExistingFile(plan) {
  const plainBackup = `${plan.path}.bak`;
  if (!existsSync(plainBackup)) {
    copyFileSync(plan.path, plainBackup);
    return `${plan.target.path}.bak`;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  let candidate = `${plan.path}.bak-${stamp}`;
  let suffix = 2;
  while (existsSync(candidate)) {
    candidate = `${plan.path}.bak-${stamp}-${suffix}`;
    suffix += 1;
  }
  copyFileSync(plan.path, candidate);
  return candidate.slice(root.length + 1);
}

let stale = false;
for (const plan of plans) {
  const { target: t, path, fileExists, merged, changed } = plan;
  if (!changed) {
    console.log(`  = ${t.path}（已是最新）`);
    continue;
  }
  stale = true;
  if (checkOnly) {
    console.log(`  ! ${t.path} 內容過期，重新執行 npx github:ilovecat1005/ai-context 更新`);
    continue;
  }
  mkdirSync(join(path, ".."), { recursive: true });
  const backup = fileExists ? backupExistingFile(plan) : null;
  writeFileSync(path, merged);
  console.log(
    `  ✓ ${t.path}${fileExists ? `（已更新，手寫內容保留，備份：${backup}）` : "（已建立）"}`,
  );
}

const detected = [
  ctx.stack.slice(0, 3).join(" · "),
  Object.keys(ctx.commands).length ? Object.entries(ctx.commands).map(([k, v]) => `${k}: ${v}`).join(" · ") : null,
].filter(Boolean);

console.log(`\n掃描 ${positional}：${detected.join("\n") || "沒有偵測到明顯的技術堆疊"}`);

if (checkOnly && stale) process.exit(1);
