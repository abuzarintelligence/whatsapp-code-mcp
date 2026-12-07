# Contributing to `whatsapp-code-mcp`

Contributions of all kinds are welcome—bug fixes, new MCP tools, client setup guides, tests, and documentation improvements.

## Core Design Principles

Before opening a PR, keep these constraints in mind:

1. **Zero npm runtime dependencies.** Everything in `src/` and `bin/` uses standard Node.js ES Modules (`>= 18.17`). Do not add third-party packages to `package.json`.
2. **Official Meta API only.** All WhatsApp messaging goes through Meta's official WhatsApp Agent Platform API (`/agent/v1`). Do not introduce unofficial WhatsApp Web scrapers.
3. **Anti-bloat tool outputs.** Every file, search, and terminal tool must cap output size and support progressive pagination (`offset`, `limit`, `max_chars`) so agent context windows stay lean.
4. **Workspace safety.** Never expose `.env`, SSH keys, or credential files over WhatsApp. Respect `FS_SCOPE` and `COMMAND_DENYLIST`.

## Local Development Setup

```bash
git clone https://github.com/abuzarintelligence/whatsapp-code-mcp.git
cd whatsapp-code-mcp
npm install
cp .env.example .env
```

Verify syntax and run the test suite:

```bash
npm run check
npm test
```

If you modify `src/transcribe_worker.py`, verify Python syntax as well:

```bash
python -m py_compile src/transcribe_worker.py
```

## Making a Pull Request

1. Check existing [Issues](https://github.com/abuzarintelligence/whatsapp-code-mcp/issues) (look for `good first issue` or `help wanted` labels) or open one first for large changes.
2. Fork the repository and create a branch from `main` (e.g., `fix/crlf-edit` or `feat/init-wizard`).
3. Keep commits focused and write tests in `test/` for new tool behavior or bug fixes.
4. Run `npm run check && npm test` and confirm everything passes.
5. Open a Pull Request using the PR template and link any related issue.

## Issue Labels

- `good first issue` — Self-contained tasks with clear scope, ideal for first-time contributors.
- `bug` — Confirmed defects or unexpected behavior.
- `enhancement` — New features, tools, or UX improvements.
- `documentation` — README, PLAYBOOK, client setup guides, or examples.
- `help wanted` — Issues where community PRs are actively welcome.
