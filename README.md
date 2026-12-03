<div align="center">

<img src="./assets/hero-banner.png" alt="whatsapp-workspace-mcp — Control Claude, Gemini, and ChatGPT AI coding agents from one WhatsApp chat with voice notes and zero dependencies" width="100%" />

# whatsapp-workspace-mcp

**Zero-dependency Model Context Protocol (MCP) server to remote-control Claude, Gemini, and ChatGPT coding agents from WhatsApp — with voice notes, multi-agent `@mentions`, cross-drive workspace switching, file transfers, and a never-terminating watchdog loop.**

`Node.js >= 18.17` · `0 Dependencies` · `MCP (stdio + Streamable HTTP)` · `WhatsApp Agent Platform` · `Multi-Agent (@claude @gemini @chatgpt)` · `Voice Notes (Faster-Whisper + Edge TTS)` · `MIT License`

[Live Demo](#-live-multi-agent--voice-workflow) · [Screenshots](#-see-it-in-action-authentic-whatsapp-interface) · [Quick Start](#-how-do-i-set-up-whatsapp-workspace-mcp) · [Multi-Agent Routing](#-how-does-multi-agent-orchestration-claude-gemini-chatgpt-work) · [Voice Notes](#-how-do-voice-notes-work-faster-whisper--edge-tts) · [Slash Commands](#-whatsapp-slash-commands-reference) · [MCP Tools](#-complete-mcp-tool-reference) · [FAQ](#-frequently-asked-questions)

> **Love coding from your phone while away from your desk?** Consider giving this repository a **⭐ Star** so other developers can discover it!

</div>

---

## What is `whatsapp-workspace-mcp`?

**`whatsapp-workspace-mcp`** is a zero-dependency Node.js (≥18.17) **Model Context Protocol (MCP) server** built on **Meta's WhatsApp Agent Platform API (`/agent/v1`)** that turns your WhatsApp chat into a real-time remote control for AI coding agents running on your local machine.

Instead of being tied to your desktop terminal or juggling fragile SSH sessions on mobile, you can message or send a voice note in WhatsApp to **Claude Code, Claude Desktop, Cursor, Gemini, ChatGPT, or any MCP-compatible client**. Your agents read and edit files across any drive, run tests and background builds, stream live progress updates back to your phone, send PDFs/logs/zips directly into chat, and stay alive for up to 12+ hours in a token-efficient keep-alive watchdog loop.

### Key Highlights

- **Zero npm runtime dependencies** — Pure ES Modules on Node.js ≥18.17. Even `ngrok` v3 is auto-downloaded locally into `vendor/ngrok/` with nothing installed globally.
- **Multiple AI agents in one WhatsApp chat** — Connect `@claude`, `@gemini`, `@chatgpt`, or custom named agents (`@backend`, `@frontend`) simultaneously. Switch the active agent with `/use <name>` or route messages inline using `@claude`, `@gemini`, `@chatgpt`, or `@all`.
- **Two-way WhatsApp Voice Notes** — Speak naturally on the go. Incoming WhatsApp voice notes are automatically transcribed locally via **Faster-Whisper** (`[VN]…[/VN]`), and agents can reply with spoken **Microsoft Edge TTS** voice notes (`[voice]…[/voice]` or `whatsapp_send_voice`) when you are driving, walking, or hands-free.
- **Never-terminating keep-alive watchdog** — `whatsapp_wait_for_message` blocks cleanly for hours with heartbeats (burning zero polling tokens) and includes a server-side watchdog alert if an agent stops listening.
- **Full workspace & terminal control on any drive** — Search projects across every drive/volume, switch workspaces mid-session (`/ws find`, `/ws use`), edit files by exact match or line range, run background dev servers, and stream live command output to WhatsApp.
- **Bidirectional file & media transfer** — Send screenshots, specs, or logs from WhatsApp directly into `<workspace>/.whatsapp-inbox/`, or pull any file, glob, or auto-zipped folder to your phone with `/get <path>`.
- **Dual MCP transports** — Works locally over **stdio** (Claude Code, Claude Desktop, Cursor) and remotely over **Streamable HTTP + ngrok** (`/mcp/<token>`) for web/cloud connectors like `claude.ai` or hosted AI assistants.

---

## 📸 See It in Action: Authentic WhatsApp Interface

Every interaction happens natively inside your standard WhatsApp chat — complete with blue read receipts, voice note waveforms, prefixed multi-agent replies (`[claude] :`, `[gemini] :`, `[chatgpt] :`), instant slash commands, and native PDF/document cards.

<table>
  <tr>
    <td align="center" width="33%">
      <strong>1. Voice Notes In &amp; Out</strong><br />
      <sub>Faster-Whisper transcription + Edge TTS spoken replies</sub><br /><br />
      <img src="./assets/whatsapp-voice-notes.png" alt="WhatsApp Dark Mode screenshot showing user sending a 0:14 voice message and receiving text progress and a 0:09 Edge TTS voice note reply from Claude" width="100%" />
    </td>
    <td align="center" width="33%">
      <strong>2. Multi-Agent <code>@claude @gemini @chatgpt</code></strong><br />
      <sub>Parallel updates from multiple AI models in one thread</sub><br /><br />
      <img src="./assets/whatsapp-multi-agent.png" alt="WhatsApp Dark Mode screenshot showing user messaging @claude @gemini @chatgpt in one chat and receiving live status updates prefixed [claude], [gemini], and [chatgpt]" width="100%" />
    </td>
    <td align="center" width="33%">
      <strong>3. Slash Commands &amp; File Transfer</strong><br />
      <sub>Instant <code>/agents</code>, <code>/get</code> PDF delivery, and <code>/status</code></sub><br /><br />
      <img src="./assets/whatsapp-files-commands.png" alt="WhatsApp Dark Mode screenshot showing /agents list, /get docs/security-audit.pdf downloading a PDF document card, and /status output" width="100%" />
    </td>
  </tr>
</table>

---

## 🎬 Live Multi-Agent & Voice Workflow

Watch how a single WhatsApp message dispatches parallel work to **Claude**, **Gemini**, and **ChatGPT**, streams live status updates as each agent completes its task, and wraps up with a spoken **Edge TTS** voice summary:

<div align="center">
  <img src="./assets/demo-multi-agent-workflow.gif" alt="Animated WhatsApp demo showing @claude, @gemini, and @chatgpt receiving a release task, streaming live progress updates, and sending an Edge TTS voice summary" width="380" />
</div>

---

## Why Control AI Coding Agents from WhatsApp?

| Capability | Local IDE / Terminal Only | Mobile SSH / Remote Desktop | `whatsapp-workspace-mcp` |
| :--- | :---: | :---: | :---: |
| **Works away from desk (commute, phone)** | ❌ | ⚠️ Clunky tiny keyboard | ✅ Native WhatsApp UI |
| **Hands-free voice coding (Voice In + Out)** | ❌ | ❌ | ✅ Faster-Whisper + Edge TTS |
| **Orchestrate Claude + Gemini + ChatGPT together** | ❌ Separate windows | ❌ Separate panes | ✅ One chat (`@claude @gemini @chatgpt`) |
| **Push notifications when builds/tests finish** | ❌ | ❌ | ✅ Instant WhatsApp alerts |
| **Send/receive screenshots, PDFs, zips** | ⚠️ Local only | ❌ Requires SCP/SFTP | ✅ Native WhatsApp media & `/get` |
| **Zero-token idle waiting** | ❌ | N/A | ✅ Long-poll watchdog loop |
| **Setup complexity** | Local | VPN + keys + tmux | ✅ `npm install` + 1 `.env` key |

---

## 🏗️ Architecture: How `whatsapp-workspace-mcp` Works

```mermaid
flowchart LR
    U["📱 You on WhatsApp\n(Text, Voice Notes, Images, /commands)"] <-->|"Long-Poll /agent/v1\n(No Webhook Needed)"| WA["WhatsApp Agent\nPlatform API"]
    WA <-->|"GET /updates · POST /messages"| CORE["⚡ whatsapp-workspace-mcp\n(Zero-Dependency Node.js)"]

    subgraph LocalWorker ["🎙️ Local Voice Pipeline (Optional)"]
        FW["Faster-Whisper\n(Incoming Voice → [VN]text[/VN])"]
        TTS["Microsoft Edge TTS\n([voice]text[/voice] → .ogg)"]
    end

    CORE <--> LocalWorker

    subgraph Transports ["🔌 MCP Transports (stdio & Streamable HTTP + ngrok)"]
        A1["🟠 Agent: claude\n/mcp/<token-1>"]
        A2["🔵 Agent: gemini\n/mcp/<token-2>"]
        A3["🟢 Agent: chatgpt\n/mcp/<token-3>"]
    end

    CORE <-->|"@claude / /use claude"| A1
    CORE <-->|"@gemini / /use gemini"| A2
    CORE <-->|"@chatgpt / /use chatgpt"| A3

    A1 & A2 & A3 <--> WS["💻 Local Workspaces (Any Drive)\nFiles · Search · Git · Terminal · Background Procs"]
```

---

## 🚀 How Do I Set Up `whatsapp-workspace-mcp`?

### Prerequisites

- **Node.js ≥ 18.17** (`node -v`)
- A **WhatsApp Agent Platform API key** (created directly inside the WhatsApp app)
- *(Optional, for remote connectors)* A free **ngrok authtoken** from your ngrok dashboard
- *(Optional, for voice notes)* Python environment with `faster-whisper` and `edge-tts`

### Step 1: Clone & Install

```bash
git clone https://github.com/abuzarintelligence/whatsapp-code-mcp.git
cd whatsapp-code-mcp
npm install
```

> **Note:** `package.json` has **0 runtime dependencies**. Running `npm install` only triggers the `postinstall` script to download a project-local `ngrok` v3 binary into `./vendor/ngrok/`. Nothing is installed globally.

### Step 2: Configure `.env`

Copy the example environment file and add your WhatsApp Agent token:

```bash
cp .env.example .env
```

Open `.env` and fill in:

```env
# WhatsApp → Settings → Agents → Create an agent → Chat info → API key
WHATSAPP_AGENT_TOKEN=your_whatsapp_agent_api_key_here

# Optional: needed for remote HTTP/ngrok mode (claude.ai, Gemini, ChatGPT, multi-agent)
NGROK_AUTHTOKEN=your_ngrok_authtoken_here
NGROK_DOMAIN=your-optional-static-domain.ngrok-free.app
```

Verify your configuration at any time with the built-in health checker:

```bash
npm run doctor
# or: node bin/cli.js --doctor
```

### Step 3: Verify Yourself as Creator

Open the agent chat you created in WhatsApp and **send any message once** (for example, `hi`). Meta's WhatsApp Agent Platform automatically verifies you as the creator so only your account can control your machine.

### Step 4: Connect Your AI Client (Local stdio OR Remote HTTP + ngrok)

#### Option A: Local `stdio` — Claude Code

```bash
claude mcp add wa -- node /absolute/path/to/whatsapp-workspace-mcp/bin/cli.js
```

#### Option B: Local `stdio` — Claude Desktop / Cursor / Windsurf

Add this to your MCP configuration (`claude_desktop_config.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "wa": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-workspace-mcp/bin/cli.js"]
    }
  }
}
```

#### Option C: Remote Streamable HTTP + ngrok (Claude.ai, Gemini, ChatGPT & Multi-Agent)

Start the interactive multi-agent hub with built-in ngrok tunneling:

```bash
npm run dev
```

This prints your private Streamable HTTP MCP endpoint:

```text
https://<your-tunnel>.ngrok-free.app/mcp/<your-secret-token>
```

Paste that URL into your remote MCP client (such as **claude.ai Custom Connectors**, **ChatGPT MCP connectors**, or **Gemini MCP clients**).

### Step 5: Start the Never-Ending Watchdog Session

Send this prompt to your AI agent (or invoke the built-in MCP prompt `whatsapp_session`, or run `/prompt` inside `npm run dev` to copy it to your clipboard):

```text
Call `playbook`, read it completely, then start the WhatsApp watchdog loop.
```

Your agent will reply on WhatsApp: `🟢 ready in <workspace>. What should I do?` — and stay online waiting for your messages!

---

## 🤖 How Does Multi-Agent Orchestration (`@claude`, `@gemini`, `@chatgpt`) Work?

One of the signature features of `whatsapp-workspace-mcp` is running **multiple independent AI coding agents through a single WhatsApp chat** — each with its own MCP endpoint, private inbox, workspace pointer, running processes, and job timer.

### 1. Create Named Agent Endpoints in the Terminal (`npm run dev`)

While `npm run dev` is running, use the built-in interactive REPL commands:

| Terminal Command | What It Does |
| :--- | :--- |
| `/new <name>` | Creates a new named agent (e.g. `/new claude`, `/new gemini`, `/new chatgpt`), generates a unique `/mcp/<token>` URL, and copies it to your clipboard. |
| `/prompt [name]` | Copies the complete standby prompt (playbook + infinite watchdog loop) for that agent to your clipboard. |
| `/url [name]` | Copies an agent's MCP URL to your clipboard. |
| `/list` or `/agents` | Lists all registered agents, their active status, and their URLs. |
| `/use <name>` | Sets which agent receives untagged WhatsApp messages by default. |
| `/rm <name>` | Removes an agent and immediately revokes its MCP URL. |

All agents and tokens are persisted in `<STATE_DIR>/agents.json` and survive restarts. Set `NGROK_DOMAIN` in `.env` so your agent URLs stay identical across restarts.

### 2. Talk to Multiple Agents from WhatsApp

- **Direct routing without switching (`/use` stays unchanged):**
  - `@claude fix the JWT refresh bug in src/auth.ts`
  - `@claude @gemini review the API contract and update the UI`
  - `@all give me a 2-line status update on your current tasks`
- **Switch default active agent:**
  - `/agents` — lists all connected agents and highlights the active one (`▶`)
  - `/use gemini` — routes all subsequent plain messages to `gemini`
- **Automatic sender tagging:** Every message sent by an agent arrives in WhatsApp automatically prefixed with its name (`[claude] :`, `[gemini] :`, `[chatgpt] :`) so you always know which model is reporting back.

---

## 🎙️ How Do Voice Notes Work? (Faster-Whisper + Edge TTS)

`whatsapp-workspace-mcp` supports **true bidirectional voice communication** right inside WhatsApp:

### Incoming Voice Notes (You Speak → Agent Reads Text)
1. Hold the microphone button in WhatsApp and speak your instructions naturally (in English, Urdu, or any Whisper-supported language).
2. The server downloads the `.ogg` voice note and sends it to a warm local Python worker (`src/transcribe_worker.py`) powered by **Faster-Whisper** (`int8` quantized CPU by default, parallel chunking enabled).
3. The transcript arrives in the agent's inbox wrapped in `[VN]…[/VN]` tags — zero manual transcription or audio decoding required by the LLM.

### Outgoing Voice Notes (Agent Speaks → You Listen)
- Agents default to concise text for code, diffs, and logs, but can send **Microsoft Edge TTS** voice notes when you are driving, walking, or asked for a verbal summary.
- Supported via two methods:
  1. Standalone tool: `whatsapp_send_voice({ text: "Sir, the build is green and all 48 tests passed." })`
  2. Inline mixed text + voice in `whatsapp_send`:
     ```text
     Sir, the fix is deployed. [voice]Sir, the fix is deployed and all forty-eight tests are green.[/voice] Changed: src/auth.ts, test/auth.test.ts
     ```
- Configure any neural voice via `WA_TTS_VOICE` in `.env` (e.g., `en-US-GuyNeural`, `en-GB-RyanNeural`, `ur-PK-AsadNeural`, `ur-PK-UzmaNeural`).

---

## ⌨️ WhatsApp Slash Commands Reference

Slash commands are intercepted and answered **instantly by the server**, even while an AI agent is busy compiling or running a long test suite:

| Command | Description |
| :--- | :--- |
| `/help` | Shows all available WhatsApp slash commands and `@mention` syntax. |
| `/status` | Reports active workspace, remaining job time, running background processes, and queued messages. |
| `/agents` | Lists all registered agents and shows which one is currently active (`▶`). |
| `/use <name \| number>` | Switches the active agent that receives untagged WhatsApp messages. |
| `@<agent> <msg>` | Routes a message to one or more specific agents (`@claude @gemini …`) without changing the active agent. |
| `@all <msg>` | Broadcasts a message to every connected agent simultaneously. |
| `/get <file \| folder \| glob>` | Instantly sends a file, glob match (`docs/**/*.pdf`), or auto-zipped folder from the workspace to your WhatsApp chat. |
| `/ws list` | Lists recently used workspaces (numbered for quick switching). |
| `/ws find <query>` | Searches across your home directory and every drive/volume for matching project folders. |
| `/ws use <n \| path \| name>` | Switches the active workspace and notifies the agent. |
| `/ws info` | Displays the current workspace path, detected project types, and git branch. |
| `/job <hours>` | Extends the keep-alive session timer (e.g., `/job 12`). |
| `/stop` | Gracefully ends the current job loop so the agent can terminate cleanly. |

---

## 🛠️ Complete MCP Tool Reference

`whatsapp-workspace-mcp` exposes **24 purpose-built MCP tools** organized into 6 categories:

| Category | Tools | Purpose |
| :--- | :--- | :--- |
| **Playbook & Session** | `playbook`, `server_status`, `job_extend` | Load operating rules (`PLAYBOOK.md`), inspect WhatsApp/workspace/process health, extend session hours. |
| **Workspace Discovery** | `workspace_list_drives`, `workspace_find`, `workspace_select`, `workspace_info` | Scan every local drive for repos (`git`, `package.json`, `Cargo.toml`, `go.mod`, etc.) and switch projects dynamically. |
| **File Operations** | `read_file`, `write_file`, `edit_file`, `change_lines`, `delete_file`, `move_file`, `list_directory` | Line-numbered reading, exact-string edits, line-range patching, and safe workspace-scoped file management. |
| **Code Search** | `search_files`, `grep_search`, `find_definition` | Fast glob search, regex grep (`content`/`files`/`count`), and symbol definition lookup (JS/TS/Py/Go/Rust/Java/C#/PHP/Ruby). |
| **Terminal & Processes** | `execute_command`, `command_output`, `command_input`, `command_kill`, `command_list` | Run builds/tests with live WhatsApp tail streaming (`notify: true`), manage background dev servers, and answer interactive prompts. |
| **WhatsApp Messaging** | `whatsapp_send`, `whatsapp_send_voice`, `whatsapp_progress`, `whatsapp_send_file`, `whatsapp_typing`, `whatsapp_check_messages`, `whatsapp_wait_for_message`, `whatsapp_status` | Send text/voice/files (up to 16 MB, auto-zipping folders), throttle progress updates to Meta's 12 msg/min limit, and run the zero-token blocking watchdog loop. |

---

## ⚙️ Environment Variables Reference

All settings live in `.env` (see [`.env.example`](./.env.example) for full inline documentation):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `WHATSAPP_AGENT_TOKEN` | *(required)* | API key from WhatsApp → Settings → Agents → Create agent → Chat info → API key. |
| `WHATSAPP_ALLOWED_USERS` | *(creator only)* | Optional comma-separated extra sender IDs allowed to message the agent. |
| `WHATSAPP_ANNOUNCE_START` | `true` | Sends a `🟢 Agent MCP online` message on startup once creator is verified. |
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
| `WHISPER_ENABLED` | `true` | Enables local Faster-Whisper transcription for incoming WhatsApp voice notes. |
| `WHISPER_MODEL` / `WHISPER_DEVICE` | `base` / `cpu` | Whisper model size (`tiny`, `base`, `small`, `medium`, `large-v3`) and compute device. |
| `WA_TTS_VOICE` | `en-US-GuyNeural` | Microsoft Edge TTS neural voice used for outgoing voice replies. |
| `AGENT_LIST_ON_MESSAGE` | `true` | Appends compact live-agent status when 2+ agents are registered. |

---

## 🔒 Security, Privacy & Safety Guardrails

- **Creator-only authentication:** Only the verified WhatsApp creator (and explicitly listed `WHATSAPP_ALLOWED_USERS`) can send commands to the server.
- **Secret-file upload refusal:** `whatsapp_send_file` and `/get` strictly refuse to send `.env`, `.env.*`, `id_rsa`, `id_ed25519`, `*.pem`, `*.pfx`, `secrets.json`, `.npmrc`, `.netrc`, and `.git-credentials`.
- **Workspace sandboxing:** By default (`FS_SCOPE=workspace`), all file reads, writes, deletes, and moves are confined to the active workspace directory.
- **Command denylist:** Dangerous destructive patterns (such as `rm -rf /`, `format`, `mkfs`, fork bombs) are blocked at the server layer via `COMMAND_DENYLIST`.
- **Encryption notice:** Per Meta's platform design, chats with WhatsApp Agents are **not end-to-end encrypted**. Never send API keys, passwords, or `.env` contents over WhatsApp.
- **Single-poller rule:** Only one running process may poll a given WhatsApp Agent API key at a time (`poll conflict` will be reported otherwise).

---

## ❓ Frequently Asked Questions

### How does `whatsapp-workspace-mcp` work without webhooks or a public server?
It uses **long polling** against Meta's WhatsApp Agent Platform API (`GET /agent/v1/updates`), so you do not need to configure webhooks or expose ports just to talk to WhatsApp. The optional built-in `ngrok` tunnel is only used when you want remote cloud AI clients (like `claude.ai`, Gemini, or ChatGPT) to connect to your local MCP server over Streamable HTTP.

### Can I run Claude, Gemini, and ChatGPT at the same time in one WhatsApp chat?
Yes. Start the server with `npm run dev`, run `/new claude`, `/new gemini`, and `/new chatgpt` to generate separate MCP URLs, and connect each AI client to its own URL. In WhatsApp, route tasks to specific models inline using `@claude`, `@gemini`, `@chatgpt`, or `@all`, or switch your default active agent with `/use <name>`.

### Do voice notes require a paid OpenAI Whisper or ElevenLabs API key?
No. Incoming voice notes are transcribed **100% locally and free** using Python `faster-whisper` (`int8` on CPU or GPU), and outgoing voice notes are synthesized **free** using Microsoft **Edge TTS** neural voices.

### Does the keep-alive watchdog loop waste LLM tokens?
No. `whatsapp_wait_for_message` blocks inside a single tool call for up to 1 hour (configurable up to 12 hours) while emitting lightweight MCP progress heartbeats every 10 seconds. The LLM only wakes up and consumes tokens when you actually send a new WhatsApp message.

### What happens if my MCP client has a short tool-call timeout?
Lower `WAIT_MIN_SECONDS` and `WAIT_DEFAULT_SECONDS` in `.env` (for example, `120` seconds). When `whatsapp_wait_for_message` returns `"no_message"`, the agent immediately loops and calls it again per [`PLAYBOOK.md`](./PLAYBOOK.md).

---

## 🤝 Contributing & License

Contributions, bug reports, and feature requests are welcome! Read [`PLAYBOOK.md`](./PLAYBOOK.md) to understand the agent behavioral contract before modifying prompts or tools.

Licensed under the **MIT License** — see [`package.json`](./package.json) for details.
