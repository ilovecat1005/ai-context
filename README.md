# ai-context

CLAUDE.md、AGENTS.md、GEMINI.md、`.github/copilot-instructions.md`、`.cursor/rules/`——每個 AI 編碼工具都要一份設定檔，內容八成重複：這個專案怎麼 build、怎麼跑測試、有哪些慣例。改了一處，其他幾處就開始說謊。

ai-context 用一行指令解決：掃描你的專案，產生這五份檔案，內容一致。之後依賴變了就再跑一次；你自己寫的補充說明（notes 區塊）會被保留下來。

```bash
npx github:ilovecat1005/ai-context
```

不需要安裝、不需要設定檔、沒有任何依賴。Node 18 以上。

## 它會偵測什麼

- 語言與框架：TypeScript、Python、Go、Rust、Java/Kotlin、Vue、Svelte、Next.js、Django 等
- 常用指令：從 package.json scripts、pyproject.toml、Makefile、go.mod、Cargo.toml 推出 dev / build / test / lint
- 慣例工具：Prettier、ESLint、ruff、black、.editorconfig
- 專案簡介：取 README 的標題與第一段

偵測不到的就誠實寫「尚未偵測到」，不編造。

## 指令

```bash
npx github:ilovecat1005/ai-context            # 產生 / 更新（預設當前目錄）
npx github:ilovecat1005/ai-context --check    # 過期則 exit 1，適合放進 CI
npx github:ilovecat1005/ai-context --dry      # 只印出內容
npx github:ilovecat1005/ai-context --only=claude,agents,gemini,copilot,cursor
```

產生的五個檔案：`CLAUDE.md`、`AGENTS.md`、`GEMINI.md`、`.github/copilot-instructions.md`、`.cursor/rules/ai-context.mdc`（Cursor 的檔案會自動帶 frontmatter）。

## 更新時我的筆記會不見嗎

不會。產生的內容夾在 `<!-- ai-context:generated -->` 標記之間，另外有一塊 `<!-- ai-context:notes -->` 專門給你寫偵測不到的東西（例如「測試都用 vitest，不要用 jest」）。重新產生時，標記外的內容和 notes 區塊都會原樣保留。

## 為什麼不做成互動式精靈 / 設定檔 / 外掛系統

因為問題就只是「三份檔案內容重複」。一個掃描器加上樣板就够了。等真的有需求再長出複雜度。

## 授權

MIT
