<div align="center">

<img src="./assets/hero-banner.png" alt="whatsapp-code-mcp — Remote-control Cursor, Windsurf, VS Code, Cline, Claude, Gemini, ChatGPT, or any MCP-compatible coding agent from one WhatsApp chat" width="100%" />

# whatsapp-code-mcp

**Text or send a voice note on WhatsApp—your local AI coding agent edits files, runs tests, and replies in its own voice, 100% free.**

Zero-dependency MCP server built on Meta's official WhatsApp Agent Platform API (`/agent/v1`). Remote-control *any* MCP-compatible coding tool (Cursor, Windsurf, VS Code Copilot, Cline, Roo Code, Zed, Claude Code, Claude Desktop, Gemini CLI, OpenAI Codex, ChatGPT, and more) from one WhatsApp chat—with two-way built-in voice, multi-agent `@mentions`, file transfers, and a never-terminating watchdog loop.

[![CI](https://github.com/abuzarintelligence/whatsapp-code-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/abuzarintelligence/whatsapp-code-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.17-339933.svg)](./package.json)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen.svg)](./package.json)

[Demos & Video](#live-workflows-cursor-ide-agents--multi-model-chat) · [Case Study](#case-study-code-locally-directly-from-the-gemini-web-app) · [Screenshots](#see-it-in-action-authentic-whatsapp-interface) · [Supported Clients](#supported-mcp-clients-not-limited-to-these) · [Comparison](#how-does-whatsapp-code-mcp-compare-to-other-whatsapp-mcp-servers) · [Quick Start](#how-do-i-set-up-whatsapp-code-mcp) · [Multi-Agent](#how-does-multi-agent-orchestration-work) · [Voice Notes](#talk-to-your-code--100-free-two-way-voice) · [Commands](#whatsapp-slash-commands-reference) · [MCP Tools](#complete-mcp-tool-reference) · [Troubleshooting](#troubleshooting--diagnostics) · [FAQ](#frequently-asked-questions)

> **Shipping code from your phone while away from your desk?** Star this repository to bookmark it and help other developers discover it.

</div>

---

## What is `whatsapp-code-mcp`?

**`whatsapp-code-mcp`** (package: `whatsapp-workspace-mcp`) is a standard-compliant, zero-dependency Node.js (≥18.17) **Model Context Protocol (MCP) server** that turns a single WhatsApp chat into a remote command center for AI coding agents running on your computer.

Because it implements the open **MCP specification** over both **stdio** and **Streamable HTTP**, it is **not restricted to Claude, Gemini, or ChatGPT**. You can connect **any MCP-compatible IDE, CLI, desktop app, or custom agent**—including **Cursor, Windsurf, VS Code (GitHub Copilot MCP), Cline, Roo Code, Zed, Claude Code, Claude Desktop, Gemini CLI, OpenAI Codex CLI, ChatGPT, Claude.ai**, or your own bespoke agent—and even run several of them side-by-side in the same WhatsApp chat.

Unlike unofficial WhatsApp Web libraries that risk account bans and expire QR sessions every ~20 days, `whatsapp-code-mcp` uses **Meta's official WhatsApp Agent Platform API (`/agent/v1`)** over long-polling—requiring **no webhooks, no QR re-scanning, no WhatsApp Business approval, and zero npm runtime dependencies**.

### Key Takeaways

- **Protocol-first, client-agnostic MCP:** Works with **any MCP client** (local `stdio` or remote Streamable HTTP). Not locked to any single AI provider or editor.
- **Official API, zero ban risk:** Connects via Meta's native WhatsApp Agent Platform API (`Settings → Agents`), not unofficial linked-device scraping.
- **Zero npm dependencies:** Pure Node.js ES Modules (≥18.17). Even `ngrok` v3 is downloaded locally into `./vendor/ngrok/` on demand—nothing global is installed.
- **Orchestrate multiple coding tools in one chat:** Run `@cursor`, `@windsurf`, `@cline`, `@claude`, `@gemini`, `@chatgpt`, or any custom-named agent simultaneously on separate `/mcp/<token>` endpoints. Route tasks inline with `@name` or `@all`, or switch your default with `/use <name>`.
- **It listens and talks back — 100% free:** Away from your keyboard? Hold the mic in WhatsApp and just talk—it listens to your voice message, gets the job done, and can reply right back in its own natural voice. Everything is 100% free with zero paid voice APIs or subscriptions.
- **Never-terminating, zero-token idle loop:** `whatsapp_wait_for_message` blocks cleanly for up to 12 hours with MCP heartbeats (burning zero polling tokens) and sends a watchdog alert if an agent exits unexpectedly.

---

## Supported MCP Clients (Not Limited to These)

Because `whatsapp-code-mcp` speaks standard MCP (`stdio` + Streamable HTTP), **any MCP-compatible tool works out of the box**. Popular tested setups include (but are not limited to):

| Category | Compatible Tools & Clients | Transport |
| :--- | :--- | :--- |
| **AI Code Editors & IDEs** | **Cursor**, **Windsurf**, **VS Code (GitHub Copilot MCP)**, **Zed**, **JetBrains AI / MCP plugins** | Local `stdio` or Streamable HTTP |
| **IDE Coding Extensions** | **Cline**, **Roo Code**, **Continue**, **Kilo Code** | Local `stdio` or Streamable HTTP |
| **Terminal Coding CLIs** | **Claude Code**, **Gemini CLI**, **OpenAI Codex CLI**, **OpenCode**, **Aider (MCP)** | Local `stdio` |
| **Desktop & Web AI Apps** | **Gemini Web (`gemini.google.com`)**, **Claude Desktop**, **Claude.ai (Custom Connectors)**, **ChatGPT (MCP Connectors)**, **Any custom MCP host** | `stdio` or Streamable HTTP + `ngrok` |

---

## See It in Action: Authentic WhatsApp Interface

Every interaction stays inside your native WhatsApp chat—with blue read receipts, voice note waveforms, prefixed replies from whichever coding tool or AI model you connected (`[cursor] :`, `[windsurf] :`, `[cline] :`, `[claude] :`, `[gemini] :`, `[chatgpt] :`), instant slash commands, and native PDF/document cards.

<table>
  <tr>
    <td align="center" width="50%">
      <strong>1. Cursor, Windsurf &amp; Cline in WhatsApp</strong><br />
      <sub>IDE coding agents refactoring code, updating Tailwind, running Jest, and replying by voice</sub><br /><br />
      <img src="./assets/whatsapp-cursor-coding-tools.png" alt="WhatsApp Dark Mode screenshot showing user messaging @cursor, @windsurf, and @cline to refactor a checkout hook, update Tailwind dark mode tokens, and add Jest snapshots, with Cursor replying with test results and a voice note" width="82%" />
    </td>
    <td align="center" width="50%">
      <strong>2. Multi-Model Chat (<code>@claude @gemini @chatgpt</code>)</strong><br />
      <sub>Parallel updates from multiple AI models in one WhatsApp thread</sub><br /><br />
      <img src="./assets/whatsapp-multi-agent.png" alt="WhatsApp Dark Mode screenshot showing user messaging @claude @gemini @chatgpt in one chat and receiving live status updates prefixed [claude], [gemini], and [chatgpt]" width="82%" />
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <strong>3. Two-Way Voice Notes (100% Free)</strong><br />
      <sub>Speak instructions on the go; receive text progress &amp; spoken replies</sub><br /><br />
      <img src="./assets/whatsapp-voice-notes.png" alt="WhatsApp Dark Mode screenshot showing user sending a 0:14 voice message and receiving text progress and a 0:09 voice note reply" width="82%" />
    </td>
    <td align="center" width="50%">
      <strong>4. Slash Commands &amp; Instant File Transfer</strong><br />
      <sub><code>/agents</code>, <code>/get</code> PDF delivery, and live <code>/status</code></sub><br /><br />
      <img src="./assets/whatsapp-files-commands.png" alt="WhatsApp Dark Mode screenshot showing /agents list, /get docs/security-audit.pdf downloading a PDF document card, and /status output" width="82%" />
    </td>
  </tr>
</table>

---

## Live Workflows: Cursor, IDE Agents & Multi-Model Chat

Watch how a single WhatsApp message dispatches parallel work across your connected MCP tools—whether that's **Cursor + Windsurf + Claude + Gemini** or **Claude + Gemini + ChatGPT**—streams live updates, and finishes with a spoken voice summary:

<table>
  <tr>
    <td align="center" width="50%">
      <strong>IDE &amp; Multi-Tool Workflow (<code>@cursor @windsurf @claude @gemini</code>)</strong><br />
      <sub><a href="./assets/demo-cursor-multi-tool.mp4">Download / Watch HD MP4 Video</a></sub><br /><br />
      <img src="./assets/demo-cursor-multi-tool.gif" alt="Animated WhatsApp demo showing @cursor, @windsurf, @claude, and @gemini preparing a PR in parallel and sending a voice wrap-up" width="340" />
    </td>
    <td align="center" width="50%">
      <strong>Multi-Model Release Workflow (<code>@claude @gemini @chatgpt</code>)</strong><br />
      <sub>Parallel backend, UI, and E2E test dispatch from one chat</sub><br /><br />
      <img src="./assets/demo-multi-agent-workflow.gif" alt="Animated WhatsApp demo showing @claude, @gemini, and @chatgpt receiving a release task, streaming live progress updates, and sending a voice summary" width="340" />
    </td>
  </tr>
</table>

---

## Case Study: Code Locally Directly from the Gemini Web App

You do not even need a local IDE open to ship code. By connecting `whatsapp-code-mcp` over Streamable HTTP (`ngrok`) to the **Gemini web app (`gemini.google.com`)**, Gemini gains full access to your local repositories, file-editing tools, and terminal—while streaming real-time progress and test results back to WhatsApp.

<div align="center">
  <img src="./assets/gemini-web-coding-case-study.jpg" alt="Gemini web app connected to Whatsapp Workspace Mcp inspecting saas-billing workspace, patching a Stripe webhook idempotency handler with PostgreSQL advisory locks, running Jest integration tests (42/42 passed), and streaming the summary to WhatsApp" width="100%" />
</div>

In the session above, a single prompt inside the Gemini web interface triggers `Whatsapp Workspace Mcp` to inspect `src/billing/webhook.ts`, patch the Stripe webhook idempotency handler with PostgreSQL advisory locks, execute the local Jest integration suite (`42/42 passed`), and deliver the summary directly to WhatsApp.

---

## How Does `whatsapp-code-mcp` Compare to Other WhatsApp MCP Servers?

Most WhatsApp MCP servers are built to read personal chat history via unofficial WhatsApp Web bridges. `whatsapp-code-mcp` is purpose-built to **remote-control local coding workspaces, terminals, and any MCP-compatible coding agent safely**.

| Feature | `whatsapp-code-mcp` (This Repo) | Unofficial Linked-Device Libraries | WhatsApp Business Cloud API MCPs | Mobile SSH / Termux |
| :--- | :---: | :---: | :---: | :---: |
| **Underlying API** | **Official Meta Agent Platform (`/agent/v1`)** | Unofficial WhatsApp Web bridge | Meta Business Cloud API | SSH / VPN |
| **Account Ban Risk** | **None** (official API) | **Yes** (violates WA ToS) | None | None |
| **QR Re-Scan Every ~20 Days** | **Never** | Required periodically | Never | N/A |
| **Runtime Dependencies** | **Node.js >= 18.17 only (0 npm deps)** | Heavy runtimes / native deps | Business verification + fees | VPN + keys + tmux |
| **MCP Clients Supported** | **Any MCP client (`stdio` + Streamable HTTP)** | Mostly local `stdio` only | Remote HTTP | N/A |
| **Multi-Agent (`@cursor @claude @gemini ...`)** | **Built-in routing & private inboxes** | Single client | Single client | Manual panes |
| **Workspace, File & Terminal Tools** | **24 built-in coding & shell tools** | Messaging only | Messaging only | Mobile keyboard only |
| **Two-Way Voice Notes** | **100% free — listens & replies in its own voice** | Optional / external setup | Usually text/templates | None |
| **Never-Terminating Keep-Alive Loop** | **Up to 12h+ zero-token blocking wait** | None | None | Drops on mobile switch |

---

## Architecture: How `whatsapp-code-mcp` Works

```mermaid
flowchart LR
    U["You on WhatsApp\n(Text, Voice Notes, Images, /commands)"] <-->|"Long-Poll /agent/v1\n(No Webhook Needed)"| WA["Meta WhatsApp Agent\nPlatform API"]
    WA <-->|"GET /updates · POST /messages"| CORE["whatsapp-code-mcp\n(Zero-Dependency Node.js)"]

    subgraph LocalWorker ["Built-In Voice (100% Free — Nothing Paid)"]
        FW["Listens to Your Voice\n(Voice Message -> Understood)"]
        TTS["Replies in Its Own Voice\n(Spoken Answer -> Voice Note)"]
    end

    CORE <--> LocalWorker

    subgraph Transports ["Any MCP Client (stdio & Streamable HTTP + ngrok)"]
        A1["Cursor / Windsurf / Cline\n/mcp/<token-1>"]
        A2["Claude Code / Desktop\n/mcp/<token-2>"]
        A3["Gemini / ChatGPT / Codex / Custom\n/mcp/<token-3>"]
    end

    CORE <-->|"@cursor · /use cursor"| A1
    CORE <-->|"@claude · /use claude"| A2
    CORE <-->|"@gemini · @chatgpt · @any"| A3

    A1 & A2 & A3 <--> WS["Local Workspaces (Any Drive)\nFiles · Search · Git · Terminal · Background Procs"]
```

---

## How Do I Set Up `whatsapp-code-mcp`?

### Prerequisites

- **Node.js ≥ 18.17** (`node -v`)
- A **WhatsApp Agent Platform API key** (created directly inside the WhatsApp app—no Meta Business account required)
- *(Optional, for remote connectors or multi-agent HTTP)* A free **ngrok authtoken**
- *(Optional, for voice notes)* Local Python voice environment (100% free, zero paid API keys)

### Step 1: Clone & Install

```bash
git clone https://github.com/abuzarintelligence/whatsapp-code-mcp.git
cd whatsapp-code-mcp
npm install
```

> **Zero-dependency note:** `package.json` has **0 runtime dependencies**. Running `npm install` only downloads a project-local `ngrok` v3 binary into `./vendor/ngrok/` via `postinstall`. Nothing is installed globally.

### Step 2: Configure `.env` & Run Doctor

```bash
cp .env.example .env
```

Edit `.env` and add your WhatsApp Agent API key:

```env
# WhatsApp → Settings → Agents → Create an agent → Chat info → API key
WHATSAPP_AGENT_TOKEN=your_whatsapp_agent_api_key_here

# Optional: for remote Streamable HTTP + ngrok mode (multi-agent hub, claude.ai, ChatGPT, remote IDEs)
NGROK_AUTHTOKEN=your_ngrok_authtoken_here
NGROK_DOMAIN=your-optional-static-domain.ngrok-free.app
```

Verify your setup immediately:

```bash
npm run doctor
```

### Step 3: Verify Yourself as Creator

Open your new agent's chat in WhatsApp and **send any message once** (for example, `hi`). Meta's WhatsApp Agent Platform automatically verifies you as the creator so only your account can control your local machine.

### Step 4: Connect Any MCP Client

Pick your IDE, CLI, or web client below (or connect any other MCP host using the same `stdio` command or Streamable HTTP URL):

#### 1. Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "whatsapp-code-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
    }
  }
}
```

#### 2. Windsurf (`~/.codeium/windsurf/mcp_config.json`)

```json
{
  "mcpServers": {
    "whatsapp-code-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
    }
  }
}
```

#### 3. VS Code — GitHub Copilot MCP (`.vscode/mcp.json`)

```json
{
  "servers": {
    "whatsapp-code-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
    }
  }
}
```

#### 4. Cline / Roo Code (`cline_mcp_settings.json`)

```json
{
  "mcpServers": {
    "whatsapp-code-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"],
      "disabled": false
    }
  }
}
```

#### 5. Zed (`settings.json`)

```json
{
  "context_servers": {
    "whatsapp-code-mcp": {
      "command": {
        "path": "node",
        "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
      }
    }
  }
}
```

#### 6. Claude Code (CLI — User or Local Scope)

```bash
# Add globally for all your projects (recommended)
claude mcp add --scope user wa -- node /absolute/path/to/whatsapp-code-mcp/bin/cli.js

# Or add to current repo only
claude mcp add --scope local wa -- node /absolute/path/to/whatsapp-code-mcp/bin/cli.js
```

> **Context-window tip for Claude Code users:** Run `/mcp` inside Claude Code at any time to check connection health or temporarily toggle the server off when you are back at your desk so tool schemas don't consume context unnecessarily.

#### 7. Claude Desktop (`claude_desktop_config.json`) & Gemini CLI (`~/.gemini/settings.json`)

```json
{
  "mcpServers": {
    "wa": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
    }
  }
}
```

#### 8. OpenAI Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.wa]
command = "node"
args = ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
```

#### 9. Remote Streamable HTTP + `ngrok` (`claude.ai`, ChatGPT, or Multi-Agent Hub)

Start the interactive multi-agent hub with automatic `ngrok` tunneling:

```bash
npm run dev
```

Copy the printed private Streamable HTTP endpoint:

```text
https://<your-tunnel>.ngrok-free.app/mcp/<your-secret-token>
```

Paste that URL into **Cursor / Windsurf (URL mode)**, **claude.ai Custom Connectors**, **ChatGPT MCP Connectors**, or any remote Streamable HTTP MCP client.

#### 10. Self-Hosted Docker (`docker compose`)

```bash
cp .env.example .env
# Add WHATSAPP_AGENT_TOKEN to .env, then start:
HOST_WORKSPACE_DIR=/path/to/your/projects docker compose up -d
```

The Streamable HTTP MCP endpoint will be available at `http://localhost:8765/mcp/<your-secret-token>`.

### Step 5: Start the Never-Ending Watchdog Session

Paste this standby prompt into your AI coding agent (or trigger the built-in MCP prompt `whatsapp_session`, or type `/prompt` inside `npm run dev` to copy it to your clipboard):

```text
Call `playbook`, read it completely, then start the WhatsApp watchdog loop.
```

Your agent will message you on WhatsApp: `ready in <workspace>. What should I do?` and stay online waiting for your instructions.

---

## How Does Multi-Agent Orchestration Work?

`whatsapp-code-mcp` lets you connect **multiple independent coding tools and AI models inside one WhatsApp chat**—for example, **Cursor** for frontend refactoring, **Windsurf** or **Cline** for tests, **Claude** for backend APIs, **Gemini** for docs, or **any custom-named MCP client**. Each agent gets its own secret `/mcp/<token>` URL, private message inbox, active workspace pointer, background process table, and job timer.

### 1. Create Named Agent Endpoints (`npm run dev`)

Use the interactive REPL commands in your terminal while `npm run dev` is running:

| Terminal Command | What It Does |
| :--- | :--- |
| `/new <name>` | Creates a new named agent (e.g. `/new cursor`, `/new windsurf`, `/new claude`, `/new gemini`, `/new chatgpt`), generates a unique `/mcp/<token>` URL, and copies it to your clipboard. |
| `/prompt [name]` | Copies the complete standby prompt (`playbook` + infinite watchdog loop) for that agent to your clipboard. |
| `/url [name]` | Copies an agent's MCP URL to your clipboard. |
| `/list` or `/agents` | Lists all registered agents, their active status, and their URLs. |
| `/use <name>` | Sets which agent receives untagged WhatsApp messages by default. |
| `/rm <name>` | Removes an agent and immediately revokes its MCP URL. |

Agents and tokens persist in `<STATE_DIR>/agents.json` across restarts. Set `NGROK_DOMAIN` in `.env` so your saved MCP URLs never change when you restart.

### 2. Route Messages & Receive Prefixed Updates on WhatsApp

- **Inline `@mentions` (active agent stays unchanged):**
  - `@cursor refactor hooks/useCheckout.ts and fix TypeScript strict errors`
  - `@windsurf @cline update Tailwind dark tokens and regenerate Jest snapshots`
  - `@claude @gemini @chatgpt review the API, update docs, and run E2E specs`
  - `@all give me a 2-line status update on your current tasks`
- **Switch default active agent:**
  - `/agents` — lists all connected agents and highlights the active one (`▶`)
  - `/use cursor` — routes all subsequent plain messages to `cursor`
- **Automatic sender tagging:** Every outgoing agent message is automatically prefixed (`[cursor] :`, `[windsurf] :`, `[claude] :`, `[gemini] :`, etc.) so you always know which tool is reporting back.

---

## Talk to Your Code — 100% Free Two-Way Voice

No need to type long prompts on a tiny phone keyboard. Just hold the microphone button in WhatsApp and speak—**whatsapp-code-mcp** listens to your voice message, understands what you need, and can even reply back in its own natural voice. **Everything is 100% free—nothing is paid, and no extra voice subscriptions or API keys are required.**

### When You Speak (It Listens)
1. Send a voice note in WhatsApp just like you're talking to a teammate (works in English, Urdu, and dozens of other languages).
2. The server automatically listens to your audio in parallel chunks right on your machine and hands your words straight to the agent—fast, private, and completely free.

### When It Replies (Its Own Voice)
- For code, diffs, and logs, the agent sends clean text. When you're walking, driving, or ask for a quick verbal update, it switches to **its own built-in voice** and sends you a WhatsApp voice note.
- Two built-in modes:
  1. Standalone voice note: `whatsapp_send_voice({ text: "Sir, the build is green and all 48 tests passed." })`
  2. Inline mixed text + voice in `whatsapp_send`:
     ```text
     Sir, the fix is deployed. [voice]Sir, the fix is deployed and all forty-eight tests are green.[/voice] Changed: src/auth.ts, test/auth.test.ts
     ```
- Pick any voice personality via `WA_TTS_VOICE` in `.env` (e.g., `en-US-GuyNeural`, `en-GB-RyanNeural`, `ur-PK-AsadNeural`, `ur-PK-UzmaNeural`).

---

## WhatsApp Slash Commands Reference

Slash commands are handled **instantly by the server**, even while an AI agent is busy compiling or running a long test suite:

| Command | Description |
| :--- | :--- |
| `/help` | Shows all available WhatsApp slash commands and `@mention` syntax. |
| `/status` | Reports active workspace, remaining job time, running background processes, and queued messages. |
| `/agents` | Lists all registered agents and highlights which one is currently active (`▶`). |
| `/use <name \| number>` | Switches the active agent that receives untagged WhatsApp messages. |
| `@<agent> <msg>` | Routes a message to one or more specific agents (`@cursor @claude …`) without switching the active agent. |
| `@all <msg>` | Broadcasts a message to every connected agent simultaneously. |
| `/get <file \| folder \| glob>` | Sends a file, glob match (`docs/**/*.pdf`), or auto-zipped folder from your workspace directly to WhatsApp. |
| `/ws list` | Lists recently used workspaces (numbered for one-tap switching). |
| `/ws find <query>` | Scans your home directory and every drive/volume for matching project folders. |
| `/ws use <n \| path \| name>` | Switches the active workspace and notifies the agent. |
| `/ws info` | Displays the current workspace path, detected project types, and git branch. |
| `/job <hours>` | Extends the keep-alive session timer (e.g., `/job 12`). |
| `/stop` | Gracefully ends the current job loop so the agent can terminate cleanly. |

---

## Complete MCP Tool Reference

`whatsapp-code-mcp` exposes **24 MCP tools**, **1 MCP resource** (`playbook://index`), and **1 MCP prompt** (`whatsapp_session`):

| Category | Tools | Purpose |
| :--- | :--- | :--- |
| **Playbook & Session** | `playbook`, `server_status`, `job_extend` | Load operating rules (`PLAYBOOK.md`), inspect WhatsApp/workspace/process health, extend session hours. |
| **Workspace Discovery** | `workspace_list_drives`, `workspace_find`, `workspace_select`, `workspace_info` | Scan every local drive for repos (`git`, `package.json`, `Cargo.toml`, `go.mod`, etc.) and switch projects dynamically. |
| **File Operations** | `read_file`, `write_file`, `edit_file`, `change_lines`, `delete_file`, `move_file`, `list_directory` | Progressive anti-bloat reading (`outline`, `head_tail`, `info`, line ranges), atomic multi-edits, CRLF-aware patching, and workspace-scoped file management. |
| **Code Search** | `search_files`, `grep_search`, `find_definition` | Paginated glob search, regex/literal grep (`content`/`files`/`count`) with char budgets, and symbol definition lookup (JS/TS/Py/Go/Rust/Java/C#/PHP/Ruby). |
| **Terminal & Processes** | `execute_command`, `command_output`, `command_input`, `command_kill`, `command_list` | Run builds/tests with live WhatsApp tail streaming (`notify: true`), manage background dev servers, and answer interactive stdin prompts. |
| **WhatsApp Messaging** | `whatsapp_send`, `whatsapp_send_voice`, `whatsapp_progress`, `whatsapp_send_file`, `whatsapp_typing`, `whatsapp_check_messages`, `whatsapp_wait_for_message`, `whatsapp_status` | Send text/voice/files (up to 16 MB, auto-zipping folders), throttle progress updates to Meta's 12 msg/min limit, and run the zero-token blocking watchdog loop. |

---

## Environment Variables Reference

All settings live in `.env` (see [`.env.example`](./.env.example) for full inline documentation):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `WHATSAPP_AGENT_TOKEN` | *(required)* | API key from WhatsApp → Settings → Agents → Create agent → Chat info → API key. |
| `WHATSAPP_ALLOWED_USERS` | *(creator only)* | Optional comma-separated extra sender IDs allowed to message the agent. |
| `WHATSAPP_ANNOUNCE_START` | `true` | Sends a `Agent MCP online` message on startup once creator is verified. |
| `WHATSAPP_PROGRESS_MIN_INTERVAL` | `15` | Minimum seconds between `whatsapp_progress` updates (respects Meta's 12 msg/min cap). |
| `WHATSAPP_MEDIA_ENABLED` | `true` | Automatically downloads incoming WhatsApp images/documents into `<workspace>/.whatsapp-inbox/`. |
| `NGROK_AUTHTOKEN` | *(optional)* | ngrok v3 authtoken for remote Streamable HTTP mode (`npm run dev` / `npm run start:ngrok`). |
| `NGROK_DOMAIN` | *(optional)* | Reserved static ngrok domain so saved multi-agent MCP URLs survive restarts. |
| `MCP_HTTP_PORT` / `MCP_HTTP_HOST` | `8765` / `127.0.0.1` | Local bind address for Streamable HTTP transport. |
| `MCP_AUTH_TOKEN` | *(auto-generated)* | Secret bearer/path token protecting the default `/mcp/<token>` endpoint. |
| `WORKSPACE_DIR` | *(none)* | Optional startup workspace path (switchable any time via `/ws use`). |
| `FS_SCOPE` | `workspace` | Restricts file tools strictly inside the selected workspace (`workspace` or `any`). |
| `COMMAND_TIMEOUT_SECONDS` | `600` | Seconds before a foreground command automatically transitions to background mode. |
| `JOB_DEFAULT_HOURS` | `12` | Default duration of a keep-alive watchdog session. |
| `WAIT_DEFAULT_SECONDS` | `3600` | Default blocking window for `whatsapp_wait_for_message` (max `43200`). |
| `WATCHDOG_IDLE_MINUTES` | `5` | Warns you on WhatsApp if your message sits unread because an agent exited or stalled. |
| `WHISPER_ENABLED` | `true` | Enables 100% free local voice-message listening for incoming WhatsApp voice notes. |
| `WHISPER_MODEL` / `WHISPER_DEVICE` | `base` / `cpu` | Voice recognition model size (`tiny`, `base`, `small`, `medium`, `large-v3`) and compute device. |
| `WA_TTS_VOICE` | `en-US-GuyNeural` | Built-in voice personality used when the agent replies with a voice note (100% free). |
| `AGENT_LIST_ON_MESSAGE` | `true` | Appends compact live-agent status when 2+ agents are registered. |

---

## Security, Privacy & Trust Model

- **Creator-only access control:** Only the verified WhatsApp creator (and explicitly listed `WHATSAPP_ALLOWED_USERS`) can send messages to the server. Unrecognized senders are ignored.
- **Zero-trust secret refusal:** `whatsapp_send_file` and `/get` strictly block `.env`, `.env.*`, `id_rsa`, `id_ed25519`, `*.pem`, `*.pfx`, `secrets.json`, `.npmrc`, `.netrc`, and `.git-credentials`.
- **Workspace sandboxing:** By default (`FS_SCOPE=workspace`), all file reads, writes, edits, moves, and deletes are confined to the active workspace root.
- **Shell command denylist:** Destructive patterns (`rm -rf /`, `format`, `mkfs`, fork bombs) are rejected at the server layer via `COMMAND_DENYLIST`.
- **Encryption notice:** Per Meta's WhatsApp Agent Platform design, chats with WhatsApp Agents are **not end-to-end encrypted**. Never paste secrets, tokens, or `.env` contents into WhatsApp.
- **Single-poller enforcement:** Only one running process may poll a given WhatsApp Agent API key at a time.

---

## Troubleshooting & Diagnostics

Run `npm run doctor` first to validate Node.js, `.env`, WhatsApp token, ngrok, and Python voice worker status.

| Symptom / Error | Cause | Fix |
| :--- | :--- | :--- |
| `auth error` in `whatsapp_status` | Expired or revoked WhatsApp Agent API key | Regenerate the key in WhatsApp → Settings → Agents → your agent → Chat info → API key, update `.env`, and restart. |
| `recipient unknown` or `queued` | Creator hasn't messaged the agent chat yet | Send any message (e.g. `hi`) to the agent chat on WhatsApp once. Queued messages deliver automatically afterward. |
| `poll conflict` | Two processes are polling the same `WHATSAPP_AGENT_TOKEN` | Stop the other running `whatsapp-workspace-mcp` instance; only one poller per agent key is allowed. |
| MCP client times out during wait | Client enforces a short tool-call timeout | Lower `WAIT_MIN_SECONDS` and `WAIT_DEFAULT_SECONDS` in `.env` (e.g., `120`). The agent will loop automatically on `"no_message"`. |
| Voice notes not working | Python voice environment not found | Set `WHISPER_CONDA_ENV` or `WHISPER_PYTHON` in `.env`, or set `WHISPER_ENABLED=false` for text-only mode. |

---

## Frequently Asked Questions

### Is `whatsapp-code-mcp` limited to Claude, Gemini, or ChatGPT?
No. It is a standard **Model Context Protocol (MCP)** server supporting both `stdio` and Streamable HTTP. You can connect **any MCP-compatible tool**—including **Cursor, Windsurf, VS Code (GitHub Copilot MCP), Cline, Roo Code, Zed, Claude Code, Claude Desktop, Gemini CLI, OpenAI Codex CLI, ChatGPT**, or your own custom MCP client.

### Will `whatsapp-code-mcp` get my WhatsApp number banned?
No. Unlike unofficial libraries that emulate WhatsApp Web, `whatsapp-code-mcp` connects exclusively to **Meta's official WhatsApp Agent Platform API (`/agent/v1`)** using the API key generated inside WhatsApp Settings.

### How does it work without webhooks or a public server?
It uses **long polling** (`GET /agent/v1/updates`) against Meta's API, so local `stdio` setups require zero inbound ports or webhooks. The optional built-in `ngrok` tunnel is only needed if you connect remote cloud AI clients or multiple HTTP agents.

### Can I run Cursor, Windsurf, Claude, and Gemini simultaneously in one WhatsApp chat?
Yes. Run `npm run dev`, create separate endpoints with `/new cursor`, `/new windsurf`, `/new claude`, `/new gemini` (or any names you choose), and attach each client to its own URL. Route tasks inline with `@cursor`, `@windsurf`, `@claude`, `@all`, or switch your default with `/use <name>`.

### Are voice messages and voice replies really 100% free?
Yes—completely free, with nothing paid. It listens to your incoming voice messages right on your own machine and replies in its own natural voice without any paid API keys, credits, or subscriptions.

### Does the never-terminating watchdog loop burn LLM tokens while idle?
No. `whatsapp_wait_for_message` blocks inside a single MCP tool call (up to 1–12 hours) while sending lightweight MCP progress heartbeats every 10 seconds. The LLM only wakes up and consumes tokens when you actually send a message.

---

## Contributing & License

Contributions, issues, and pull requests are welcome!

- Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) for local setup, zero-dependency rules, and PR guidelines.
- Review [`ROADMAP.md`](./ROADMAP.md) for planned milestones and project scope.
- Read [`PLAYBOOK.md`](./PLAYBOOK.md) before modifying agent prompts or tools.
- Participation is governed by our [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).
- See [`CHANGELOG.md`](./CHANGELOG.md) for release history.

Licensed under the **MIT License** — see [`LICENSE`](./LICENSE) for details.
