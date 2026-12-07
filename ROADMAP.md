# Roadmap & Project Scope

This document outlines the direction of `whatsapp-code-mcp` so contributors know what is in scope and where help is most valuable.

## Project Vision

Make it effortless, safe, and 100% free to remote-control any local AI coding agent from a single WhatsApp chat—with zero npm dependencies, official Meta API compliance, progressive anti-bloat developer tools, and built-in two-way voice notes.

## Current Capabilities (v1.0.0)

- Official Meta WhatsApp Agent Platform (`/agent/v1`) long-polling transport (no webhooks, no QR re-scans).
- Client-agnostic MCP server supporting both local `stdio` and remote Streamable HTTP with `ngrok` health watchdog.
- Multi-agent orchestration (`/new`, `/use`, `@mentions`, `@all`) with isolated workspaces, inboxes, and process tables.
- Progressive anti-bloat file, search, and terminal tools (`read_file` outline/head_tail/info/char-budget, atomic multi-edit, CRLF handling, paginated `grep_search`/`search_files`).
- Built-in local two-way voice pipeline with silence-aware parallel chunking and per-chunk timeout protection.

## Planned Milestones

### Near Term
- **One-command interactive setup (`npx whatsapp-workspace-mcp init`)** — guided `.env` creation, creator verification check, and client config snippet generator.
- **Cross-platform voice installer** — automated local voice environment check and setup helper for macOS, Linux, and Windows.
- **Structured diff preview tool** — compact unified diff tool (`git_diff` / `workspace_diff`) for fast mobile code review on WhatsApp.

### Medium Term
- **Read-only / approval mode** — optional WhatsApp confirmation prompt before destructive shell commands or file deletions.
- **Expanded MCP client presets** — ready-to-paste setup snippets and troubleshooting notes for additional MCP hosts.
- **Webhook transport option** — optional inbound webhook mode alongside long-polling for always-on VPS deployments.

## Out of Scope

- Unofficial WhatsApp Web emulation or linked-device scraping libraries.
- Paid voice APIs or mandatory third-party cloud accounts.
- Heavy runtime dependency trees in Node.js.
