<div align="center">

<img src="./assets/hero-banner.png" alt="whatsapp-code-mcp — Remote-control Claude Code, Gemini CLI, Codex, Cursor, and ChatGPT coding agents from one WhatsApp chat using Meta's official WhatsApp Agent Platform API" width="100%" />

# whatsapp-code-mcp

**Zero-dependency Model Context Protocol (MCP) server built on Meta's official WhatsApp Agent Platform API (`/agent/v1`) — remote-control Claude, Gemini, and ChatGPT coding agents across any local drive from one WhatsApp chat, with two-way voice notes, multi-agent `@mentions`, file transfers, and a never-terminating watchdog loop.**

`Node.js >= 18.17` · `0 npm Dependencies` · `Official Meta Agent API (No Ban Risk)` · `stdio + Streamable HTTP` · `Faster-Whisper + Edge TTS` · `MIT License`

[Demo](#-live-multi-agent--voice-workflow) · [Screenshots](#-see-it-in-action-authentic-whatsapp-interface) · [Comparison](#-how-does-whatsapp-code-mcp-compare-to-other-whatsapp-mcp-servers) · [Quick Start](#-how-do-i-set-up-whatsapp-code-mcp) · [Multi-Agent](#-how-does-multi-agent-orchestration-claude-gemini-chatgpt-work) · [Voice Notes](#-how-do-voice-notes-work-faster-whisper--edge-tts) · [Commands](#-whatsapp-slash-commands-reference) · [MCP Tools](#-complete-mcp-tool-reference) · [Troubleshooting](#-troubleshooting--diagnostics) · [FAQ](#-frequently-asked-questions)

> **Shipping code from your phone while away from your desk?** Star this repository (**⭐**) to bookmark it and help other developers find it.

</div>

---

## What is `whatsapp-code-mcp`?

**`whatsapp-code-mcp`** (package: `whatsapp-workspace-mcp`) is an open-source, zero-dependency Node.js (≥18.17) **Model Context Protocol (MCP) server** that turns a single WhatsApp chat into a remote command center for AI coding agents running on your computer.

Unlike unofficial WhatsApp Web scrapers (`whatsmeow` or `Baileys`) that risk account bans and expire QR sessions every ~20 days, `whatsapp-code-mcp` uses **Meta's official WhatsApp Agent Platform API (`/agent/v1`)** over long-polling—requiring **no webhooks, no QR re-scanning, no WhatsApp Business approval, and zero npm runtime dependencies**.

### Key Takeaways

- **Official API, zero ban risk:** Connects via Meta's native WhatsApp Agent Platform API (`Settings → Agents`), not unofficial linked-device scraping.
- **Zero npm dependencies:** Pure Node.js ES Modules (≥18.17). Even `ngrok` v3 is downloaded locally into `./vendor/ngrok/` on demand—nothing global is installed.
- **Orchestrate multiple AI models in one chat:** Run **Claude**, **Gemini**, and **ChatGPT** simultaneously on separate `/mcp/<token>` endpoints. Route tasks inline with `@claude`, `@gemini`, `@chatgpt`, or `@all`, or switch your default with `/use <name>`.
- **Hands-free two-way voice notes:** Incoming WhatsApp voice notes are transcribed locally for free via **Faster-Whisper** (`[VN]…[/VN]`); agents can reply with spoken **Microsoft Edge TTS** voice notes (`[voice]…[/voice]` or `whatsapp_send_voice`).
- **Never-terminating, zero-token idle loop:** `whatsapp_wait_for_message` blocks cleanly for up to 12 hours with MCP heartbeats (burning zero polling tokens) and sends a watchdog alert if an agent exits unexpectedly.
- **Works with every major MCP client:** Supports local **stdio** (Claude Code, Claude Desktop, Cursor, Gemini CLI, OpenAI Codex CLI) and remote **Streamable HTTP + ngrok** (`claude.ai`, ChatGPT, and hosted AI connectors).

---

## 📸 See It in Action: Authentic WhatsApp Interface

Every interaction stays inside your native WhatsApp chat—with blue read receipts, voice note waveforms, prefixed multi-agent replies (`[claude] :`, `[gemini] :`, `[chatgpt] :`), instant slash commands, and native PDF/document cards.

<table>
  <tr>
    <td align="center" width="33%">
      <strong>1. Two-Way Voice Notes</strong><br />
      <sub>Local Faster-Whisper input + Edge TTS spoken replies</sub><br /><br />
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

One WhatsApp message dispatches parallel work to **Claude**, **Gemini**, and **ChatGPT**, streams live status updates as each agent finishes, and closes with a spoken **Edge TTS** voice summary:

<div align="center">
  <img src="./assets/demo-multi-agent-workflow.gif" alt="Animated WhatsApp demo showing @claude, @gemini, and @chatgpt receiving a release task, streaming live progress updates, and sending an Edge TTS voice summary" width="380" />
</div>

---

## ⚖️ How Does `whatsapp-code-mcp` Compare to Other WhatsApp MCP Servers?

Most WhatsApp MCP servers are built to read personal chat history via unofficial WhatsApp Web bridges. `whatsapp-code-mcp` is purpose-built to **remote-control local coding workspaces, terminals, and multiple AI agents safely**.

| Feature | `whatsapp-code-mcp` (This Repo) | Unofficial Linked-Device MCPs (`whatsmeow` / `Baileys`) | WhatsApp Business Cloud API MCPs | Mobile SSH / Termux |
| :--- | :---: | :---: | :---: | :---: |
| **Underlying API** | **Official Meta Agent Platform (`/agent/v1`)** | Unofficial WhatsApp Web bridge | Meta Business Cloud API | SSH / VPN |
| **Account Ban Risk** | ✅ **None** (official API) | ⚠️ **Yes** (violates WA ToS) | ✅ None | ✅ None |
| **QR Re-Scan Every ~20 Days** | ✅ **Never** | ❌ Required periodically | ✅ Never | N/A |
| **Runtime Dependencies** | ✅ **Node.js ≥18.17 only (0 npm deps)** | ❌ Go + Python + `uv` + C compiler | ⚠️ Business verification + fees | ⚠️ VPN + keys + tmux |
| **MCP Transports** | ✅ **stdio + Streamable HTTP + ngrok** | ⚠️ Mostly local stdio only | ✅ Remote HTTP | N/A |
| **Multi-Agent (`@claude @gemini @chatgpt`)** | ✅ **Built-in routing & private inboxes** | ❌ Single client | ❌ Single client | ❌ Manual panes |
| **Workspace, File & Terminal Tools** | ✅ **24 built-in coding & shell tools** | ❌ Messaging only | ❌ Messaging only | ⚠️ Tiny mobile keyboard |
| **Two-Way Voice Notes** | ✅ **Free local Faster-Whisper + Edge TTS** | ⚠️ Optional / requires FFmpeg or API | ❌ Usually text/templates | ❌ |
| **Never-Terminating Keep-Alive Loop** | ✅ **Up to 12h+ zero-token blocking wait** | ❌ | ❌ | ⚠️ Drops on mobile switch |

---

## 🏗️ Architecture: How `whatsapp-code-mcp` Works

```mermaid
flowchart LR
    U["📱 You on WhatsApp\n(Text, Voice Notes, Images, /commands)"] <-->|"Long-Poll /agent/v1\n(No Webhook Needed)"| WA["Meta WhatsApp Agent\nPlatform API"]
    WA <-->|"GET /updates · POST /messages"| CORE["⚡ whatsapp-code-mcp\n(Zero-Dependency Node.js)"]

    subgraph LocalWorker ["🎙️ Local Voice Pipeline (Optional, 100% Free)"]
        FW["Faster-Whisper\n(Incoming Voice → [VN]text[/VN])"]
        TTS["Microsoft Edge TTS\n([voice]text[/voice] → .ogg)"]
    end

    CORE <--> LocalWorker

    subgraph Transports ["🔌 MCP Transports (stdio & Streamable HTTP + ngrok)"]
        A1["🟠 Agent: claude\n/mcp/<token-1>"]
        A2["🔵 Agent: gemini\n/mcp/<token-2>"]
        A3["🟢 Agent: chatgpt\n/mcp/<token-3>"]
    end

    CORE <-->|"@claude · /use claude"| A1
    CORE <-->|"@gemini · /use gemini"| A2
    CORE <-->|"@chatgpt · /use chatgpt"| A3

    A1 & A2 & A3 <--> WS["💻 Local Workspaces (Any Drive)\nFiles · Search · Git · Terminal · Background Procs"]
```

---

## 🚀 How Do I Set Up `whatsapp-code-mcp`?

### Prerequisites

- **Node.js ≥ 18.17** (`node -v`)
- A **WhatsApp Agent Platform API key** (created directly inside the WhatsApp mobile/desktop app—no Meta Business account required)
- *(Optional, for remote connectors)* A free **ngrok authtoken**
- *(Optional, for voice notes)* Python environment with `faster-whisper` and `edge-tts`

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

# Optional: for remote Streamable HTTP + ngrok mode (claude.ai, ChatGPT, Gemini, multi-agent)
NGROK_AUTHTOKEN=your_ngrok_authtoken_here
NGROK_DOMAIN=your-optional-static-domain.ngrok-free.app
```

Verify your setup immediately:

```bash
npm run doctor
```

### Step 3: Verify Yourself as Creator

Open your new agent's chat in WhatsApp and **send any message once** (for example, `hi`). Meta's WhatsApp Agent Platform automatically verifies you as the creator so only your account can control your local machine.

### Step 4: Connect Your AI Coding Client

Pick your client below (every major MCP config format is supported):

#### 1. Claude Code (CLI — User, Local, or Team Project Scope)

```bash
# Add globally for all your projects (recommended)
claude mcp add --scope user wa -- node /absolute/path/to/whatsapp-code-mcp/bin/cli.js

# Or add to current repo only
claude mcp add --scope local wa -- node /absolute/path/to/whatsapp-code-mcp/bin/cli.js
```

> **Context-window tip for Claude Code users:** Run `/mcp` inside Claude Code at any time to check connection health or temporarily toggle the server off when you are back at your desk so tool schemas don't consume context unnecessarily.

#### 2. Claude Desktop (`claude_desktop_config.json`)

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

#### 3. Cursor / Windsurf (`.cursor/mcp.json`)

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

#### 4. Gemini CLI (`~/.gemini/settings.json`)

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

#### 5. OpenAI Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.wa]
command = "node"
args = ["/absolute/path/to/whatsapp-code-mcp/bin/cli.js"]
```

#### 6. Remote Streamable HTTP + ngrok (`claude.ai`, ChatGPT, Gemini Web & Multi-Agent)

Start the interactive multi-agent hub with automatic `ngrok` tunneling:

```bash
npm run dev
```

Copy the printed private Streamable HTTP endpoint:

```text
https://<your-tunnel>.ngrok-free.app/mcp/<your-secret-token>
```

Paste that URL into **claude.ai Custom Connectors**, **ChatGPT MCP Connectors**, or any remote Streamable HTTP MCP client.

### Step 5: Start the Never-Ending Watchdog Session

Paste this standby prompt into your AI agent (or trigger the built-in MCP prompt `whatsapp_session`, or type `/prompt` inside `npm run dev` to copy it to your clipboard):

```text
Call `playbook`, read it completely, then start the WhatsApp watchdog loop.
```

Your agent will message you on WhatsApp: `🟢 ready in <workspace>. What should I do?` and stay online waiting for your instructions.

---

## 🤖 How Does Multi-Agent Orchestration (`@claude`, `@gemini`, `@chatgpt`) Work?

`whatsapp-code-mcp` lets you run **multiple independent AI coding agents inside one WhatsApp chat**. Each agent has its own secret `/mcp/<token>` URL, private message inbox, active workspace pointer, background process table, and job timer.

### 1. Create Named Agent Endpoints (`npm run dev`)

Use the interactive REPL commands in your terminal while `npm run dev` is running:

| Terminal Command | What It Does |
| :--- | :--- |
| `/new <name>` | Creates a new named agent (e.g. `/new claude`, `/new gemini`, `/new chatgpt`), generates a unique `/mcp/<token>` URL, and copies it to your clipboard. |
| `/prompt [name]` | Copies the complete standby prompt (`playbook` + infinite watchdog loop) for that agent to your clipboard. |
| `/url [name]` | Copies an agent's MCP URL to your clipboard. |
| `/list` or `/agents` | Lists all registered agents, their active status, and their URLs. |
| `/use <name>` | Sets which agent receives untagged WhatsApp messages by default. |
| `/rm <name>` | Removes an agent and immediately revokes its MCP URL. |

Agents and tokens persist in `<STATE_DIR>/agents.json` across restarts. Set `NGROK_DOMAIN` in `.env` so your saved MCP URLs never change when you restart.

### 2. Route Messages & Receive Prefixed Updates on WhatsApp

- **Inline `@mentions` (active agent stays unchanged):**
  - `@claude fix the JWT refresh bug in src/auth.ts`
  - `@claude @gemini review the API schema and update the React form`
  - `@all give me a 2-line status update on your current tasks`
- **Switch default active agent:**
  - `/agents` — lists all connected agents and highlights the active one (`▶`)
  - `/use gemini` — routes all subsequent plain messages to `gemini`
- **Automatic sender tagging:** Every outgoing agent message is automatically prefixed (`[claude] :`, `[gemini] :`, `[chatgpt] :`) so you always know which model is reporting back.

---

## 🎙️ How Do Voice Notes Work? (Faster-Whisper + Edge TTS)

`whatsapp-code-mcp` provides **100% free, bidirectional voice notes** inside WhatsApp—no OpenAI Whisper API or ElevenLabs subscription required.

### Incoming Voice Notes (You Speak → Agent Reads Transcript)
1. Hold the microphone button in WhatsApp and speak naturally (English, Urdu, or any Whisper-supported language).
2. The server downloads the `.ogg` audio and passes it to a warm local Python worker (`src/transcribe_worker.py`) running **Faster-Whisper** (`int8` CPU quantization with parallel chunking by default).
3. The transcript lands in the agent's inbox wrapped in `[VN]…[/VN]` tags—the LLM never touches raw audio files.

### Outgoing Voice Notes (Agent Speaks → You Listen)
- Agents default to concise text for code, diffs, file paths, and logs, and switch to spoken **Microsoft Edge TTS** voice notes when you are driving, walking, or ask for a verbal update.
- Two built-in modes:
  1. Standalone voice note: `whatsapp_send_voice({ text: "Sir, the build is green and all 48 tests passed." })`
  2. Inline mixed text + voice in `whatsapp_send`:
     ```text
     Sir, the fix is deployed. [voice]Sir, the fix is deployed and all forty-eight tests are green.[/voice] Changed: src/auth.ts, test/auth.test.ts
     ```
- Configure any neural voice via `WA_TTS_VOICE` in `.env` (e.g., `en-US-GuyNeural`, `en-GB-RyanNeural`, `ur-PK-AsadNeural`, `ur-PK-UzmaNeural`).

---

## ⌨️ WhatsApp Slash Commands Reference

Slash commands are handled **instantly by the server**, even while an AI agent is busy compiling or running a long test suite:

| Command | Description |
| :--- | :--- |
| `/help` | Shows all available WhatsApp slash commands and `@mention` syntax. |
| `/status` | Reports active workspace, remaining job time, running background processes, and queued messages. |
| `/agents` | Lists all registered agents and highlights which one is currently active (`▶`). |
| `/use <name \| number>` | Switches the active agent that receives untagged WhatsApp messages. |
| `@<agent> <msg>` | Routes a message to one or more specific agents (`@claude @gemini …`) without switching the active agent. |
| `@all <msg>` | Broadcasts a message to every connected agent simultaneously. |
| `/get <file \| folder \| glob>` | Sends a file, glob match (`docs/**/*.pdf`), or auto-zipped folder from your workspace directly to WhatsApp. |
| `/ws list` | Lists recently used workspaces (numbered for one-tap switching). |
| `/ws find <query>` | Scans your home directory and every drive/volume for matching project folders. |
| `/ws use <n \| path \| name>` | Switches the active workspace and notifies the agent. |
| `/ws info` | Displays the current workspace path, detected project types, and git branch. |
| `/job <hours>` | Extends the keep-alive session timer (e.g., `/job 12`). |
| `/stop` | Gracefully ends the current job loop so the agent can terminate cleanly. |

---

## 🛠️ Complete MCP Tool Reference

`whatsapp-code-mcp` exposes **24 MCP tools**, **1 MCP resource** (`playbook://index`), and **1 MCP prompt** (`whatsapp_session`):

| Category | Tools | Purpose |
| :--- | :--- | :--- |
| **Playbook & Session** | `playbook`, `server_status`, `job_extend` | Load operating rules (`PLAYBOOK.md`), inspect WhatsApp/workspace/process health, extend session hours. |
| **Workspace Discovery** | `workspace_list_drives`, `workspace_find`, `workspace_select`, `workspace_info` | Scan every local drive for repos (`git`, `package.json`, `Cargo.toml`, `go.mod`, etc.) and switch projects dynamically. |
| **File Operations** | `read_file`, `write_file`, `edit_file`, `change_lines`, `delete_file`, `move_file`, `list_directory` | Line-numbered reading, exact-string edits, line-range patching, and workspace-scoped file management. |
| **Code Search** | `search_files`, `grep_search`, `find_definition` | Fast glob search, regex grep (`content`/`files`/`count`), and symbol definition lookup (JS/TS/Py/Go/Rust/Java/C#/PHP/Ruby). |
| **Terminal & Processes** | `execute_command`, `command_output`, `command_input`, `command_kill`, `command_list` | Run builds/tests with live WhatsApp tail streaming (`notify: true`), manage background dev servers, and answer interactive stdin prompts. |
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

## 🔒 Security, Privacy & Trust Model

- **Creator-only access control:** Only the verified WhatsApp creator (and explicitly listed `WHATSAPP_ALLOWED_USERS`) can send messages to the server. Unrecognized senders are ignored.
- **Zero-trust secret refusal:** `whatsapp_send_file` and `/get` strictly block `.env`, `.env.*`, `id_rsa`, `id_ed25519`, `*.pem`, `*.pfx`, `secrets.json`, `.npmrc`, `.netrc`, and `.git-credentials`.
- **Workspace sandboxing:** By default (`FS_SCOPE=workspace`), all file reads, writes, edits, moves, and deletes are confined to the active workspace root.
- **Shell command denylist:** Destructive patterns (`rm -rf /`, `format`, `mkfs`, fork bombs) are rejected at the server layer via `COMMAND_DENYLIST`.
- **Encryption notice:** Per Meta's WhatsApp Agent Platform design, chats with WhatsApp Agents are **not end-to-end encrypted**. Never paste secrets, tokens, or `.env` contents into WhatsApp.
- **Single-poller enforcement:** Only one running process may poll a given WhatsApp Agent API key at a time.

---

## 🩺 Troubleshooting & Diagnostics

Run `npm run doctor` first to validate Node.js, `.env`, WhatsApp token, ngrok, and Python voice worker status.

| Symptom / Error | Cause | Fix |
| :--- | :--- | :--- |
| `auth error` in `whatsapp_status` | Expired or revoked WhatsApp Agent API key | Regenerate the key in WhatsApp → Settings → Agents → your agent → Chat info → API key, update `.env`, and restart. |
| `recipient unknown` or `queued` | Creator hasn't messaged the agent chat yet | Send any message (e.g. `hi`) to the agent chat on WhatsApp once. Queued messages deliver automatically afterward. |
| `poll conflict` | Two processes are polling the same `WHATSAPP_AGENT_TOKEN` | Stop the other running `whatsapp-workspace-mcp` instance; only one poller per agent key is allowed. |
| MCP client times out during wait | Client enforces a short tool-call timeout | Lower `WAIT_MIN_SECONDS` and `WAIT_DEFAULT_SECONDS` in `.env` (e.g., `120`). The agent will loop automatically on `"no_message"`. |
| Voice notes not transcribing | Python `faster-whisper` env not found | Set `WHISPER_CONDA_ENV` or `WHISPER_PYTHON` in `.env`, or set `WHISPER_ENABLED=false` for text-only mode. |

---

## ❓ Frequently Asked Questions

### Will `whatsapp-code-mcp` get my WhatsApp number banned?
No. Unlike unofficial `whatsmeow` or `Baileys` WhatsApp MCP bridges that emulate WhatsApp Web, `whatsapp-code-mcp` connects exclusively to **Meta's official WhatsApp Agent Platform API (`/agent/v1`)** using the API key generated inside WhatsApp Settings.

### How does it work without webhooks or a public server?
It uses **long polling** (`GET /agent/v1/updates`) against Meta's API, so local `stdio` setups require zero inbound ports or webhooks. The optional built-in `ngrok` tunnel is only needed if you connect remote cloud AI clients (`claude.ai`, ChatGPT, Gemini Web) over Streamable HTTP.

### Can I run Claude, Gemini, and ChatGPT simultaneously in one WhatsApp chat?
Yes. Run `npm run dev`, create separate endpoints with `/new claude`, `/new gemini`, and `/new chatgpt`, and attach each AI client to its own URL. Route tasks inline with `@claude`, `@gemini`, `@chatgpt`, or `@all`, or switch your default with `/use <name>`.

### Do voice notes require paid Whisper or ElevenLabs API keys?
No. Incoming voice notes transcribe **locally and free** using `faster-whisper`, and outgoing voice notes synthesize **free** using Microsoft **Edge TTS** neural voices.

### Does the never-terminating watchdog loop burn LLM tokens while idle?
No. `whatsapp_wait_for_message` blocks inside a single MCP tool call (up to 1–12 hours) while sending lightweight MCP progress heartbeats every 10 seconds. The LLM only wakes up and consumes tokens when you actually send a message.

---

## 🤝 Contributing & License

Contributions, issues, and pull requests are welcome! Read [`PLAYBOOK.md`](./PLAYBOOK.md) to review the agent behavioral contract before modifying prompts or tools.

Licensed under the **MIT License** — see [`package.json`](./package.json) for details.
