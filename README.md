<p align="center">
  <img src="build/icon.png" alt="IUMAN logo" width="180" height="180">
</p>

<h1 align="center">IUMAN</h1>

<p align="center"><strong>Local intelligence. Human control.</strong></p>

IUMAN is a local-first agentic IDE for Apple Silicon. It combines Monaco, workspace-aware AI tools, a persistent terminal, browser and writing modes, automatic model routing, and local inference without mandatory cloud accounts or API keys.

## Highlights

- 100% local inference through Ollama, llama.cpp, or another OpenAI-compatible server
- Monaco editor with multi-file state, save shortcuts, and workspace context
- Agent tools for file access, shell commands, GitHub, and web content
- Explicit diff review before agent and generated file writes
- Persistent per-workspace checkpoints with one-click **Undo** for the latest IUMAN change
- Automatic GitHub release checks with an in-app **Upgrade** button, verified download, install, and restart
- Persistent terminal sessions with live output
- Coding, Browser, and Writing modes
- Background Writing generation with TXT, Markdown, and Word-compatible DOC export
- Session restoration for workspace, open files, unsaved edits, browser URL, drafts, and panel sizes
- Branded IUMAN application icon, startup splash, and title-bar identity sourced from `build/icon.png`
- Live model name, generation status, tokens per second, and total task time
- Automatic model routing with adaptive performance statistics
- Optimized Qwen4-35B-A3B support for 16 GB M2 Pro systems through llama.cpp lazy loading

## Download

Download the latest Apple Silicon build from [GitHub Releases](https://github.com/willmartAQE/IUMAN/releases/latest):

- **DMG** — standard macOS installer
- **ZIP** — portable `.app` archive

The current build is ad-hoc signed but not Apple-notarized. On first launch, use **Control-click → Open**. If macOS still reports the app as damaged after copying it to `/Applications`, run:

```bash
xattr -dr com.apple.quarantine /Applications/IUMAN.app
```

## Requirements

- macOS on Apple Silicon
- 16 GB unified memory minimum
- Node.js 20 or later
- Ollama for lightweight local models
- Optional llama.cpp backend for Qwen4 and local GGUF models

## Quick Start

```bash
npm install
npm run dev
```

Validation and production build:

```bash
npm run typecheck
npm run build
npm run build:mac
```

`npm run build:mac` creates ARM64 DMG and ZIP artifacts under `dist/`.

## Automatic Updates
IUMAN checks the latest stable GitHub release at startup and every six hours. When a newer version is available, an **Upgrade to x.y.z** button appears beside the IUMAN logo in the title bar. Clicking it:

1. downloads the Apple Silicon ZIP from the official IUMAN GitHub release;
2. verifies its published SHA-256 checksum, bundle identifier, version, and macOS code seal;
3. replaces the current app and restarts IUMAN.

macOS may request administrator approval when IUMAN is installed in a protected `/Applications` directory. Automatic installation is refused when the app runs from a DMG or an App Translocation path.

Version `0.1.1` predates the updater, so it must be upgraded manually once. Automatic upgrades work from `0.1.2` onward.

Release maintainers must publish all three matching assets:

```text
IUMAN-x.y.z-arm64.dmg
IUMAN-x.y.z-arm64-mac.zip
SHA256SUMS-vx.y.z.txt
```

Create the checksum manifest after packaging with:

```bash
npm run release:checksums
```

## Recommended Models for 16 GB

| Task | Recommended model | Backend |
|---|---|---|
| Rich UI planning and complex review | Qwen4-35B-A3B UD-IQ2_XXS | llama.cpp |
| HTML, CSS, JavaScript, and general coding | Qwen 2.5 Coder 7B | Ollama |
| Fast coding | Qwen 2.5 Coder 3B | Ollama |
| Writing | Gemma 3 4B | Ollama |
| Fast tools and short tasks | Llama 3.2 3B | Ollama |

## Automatic Model Routing

IUMAN supports four routing profiles:

- **Auto** — selects the best model for each task and phase
- **Fast** — prefers 3B models
- **Quality** — prefers Qwen4 for complex reasoning and rich UI work
- **Fixed** — always uses the manually selected model

The router keeps one large model resident at a time, verifies unload operations, and can switch models between planning, tool execution, coding, and review phases. It stores local performance statistics under:

```text
~/.iuman/model-performance.json
```

Observed speed, reliability, and duration are available under **Settings → Advanced**.

## Qwen4 on M2 Pro 16 GB

IUMAN supports the verified Unsloth `Qwen4-35B-A3B-UD-IQ2_XXS` two-shard GGUF with:

```text
--load-mode mmap
--lazy-mode on
-ot per_layer_token_embd=CPU
-ngl 35
-c 8192
-np 1
-fa on
-ctk q8_0
-ctv q8_0
--spec-type draft-mtp
--spec-draft-n-max 2
```

The model is stored under `~/.iuman/models/`. IUMAN verifies both shard sizes and SHA-256 hashes before enabling startup.

## Writing Mode

Writing generation streams directly into the upper editor and continues while switching to Coding or Browser mode. Generated text can be edited and exported as:

- Markdown (`.md`)
- Plain text (`.txt`)
- Microsoft Word 97–2003 (`.doc`, converted through macOS `textutil`)

## Diff Review, Checkpoints, and Undo
Before IUMAN applies agent-generated file content, it shows a multi-file diff with additions and removals. Rejecting the dialog leaves the workspace unchanged. Approving it stores each file's previous state under:

```text
~/.iuman/checkpoints/
```

Use **Undo** in the title bar to restore the latest completed IUMAN checkpoint. Existing files return to their previous contents, and files created by that checkpoint are removed. Batch writes roll back immediately if any file fails, and IUMAN retains up to 20 checkpoints per workspace.

Shell commands still require explicit approval, but their arbitrary filesystem side effects are not included in file checkpoints.

## Security

- `contextIsolation: true`
- `nodeIntegration: false`
- sandboxed renderer
- typed `contextBridge` API exposed as `window.iuman`
- Zod validation at IPC boundaries
- workspace path validation
- approval dialogs before mutating tools
- SHA-256 verification for Qwen4 model shards
- verified PID, command, and model path before stopping an adopted llama.cpp server

## Project Structure

```text
src/
├── main/
│   ├── agent/          # Agent loop and tool calling
│   ├── backends/       # Ollama, llama.cpp, vLLM, Hugging Face
│   ├── checkpoints/    # Diff application, snapshots, and rollback
│   ├── engine/         # Streaming inference manager
│   ├── routing/        # Model router and adaptive statistics
│   ├── terminal/       # Persistent shell manager
│   ├── tools/          # Workspace, shell, web, and GitHub tools
│   ├── database.ts
│   ├── index.ts
│   └── ipc/handlers.ts
├── preload/            # Typed renderer bridge
└── renderer/           # React, Monaco, xterm, and UI panels
```

## Data Migration

On first launch, IUMAN migrates the previous application profile and local model directory to the new IUMAN paths. A compatibility link is retained so existing llama.cpp launchers and downloaded Qwen4 files continue to work.

## Offline Operation

After the required models are downloaded, core coding, writing, terminal, and workspace features run locally. Web and GitHub tools require network access only when explicitly used.

## License

MIT
