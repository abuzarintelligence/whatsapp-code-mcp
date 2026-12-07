# Changelog

All notable changes to this project will be documented in this file.

## [1.0.0] - 2026-12-07

### Added
- Zero-dependency MCP server supporting both `stdio` and Streamable HTTP transports.
- Official Meta WhatsApp Agent Platform (`/agent/v1`) long-polling client with rate limiting, media downloads, and creator verification.
- Multi-agent hub (`/new`, `/use`, `/agents`, `@mentions`, `@all`) with per-agent workspaces, inboxes, and background processes.
- Progressive anti-bloat coding tools:
  - `read_file` with 250-line / 24k-char default budget, `max_chars`, `max_line_length`, negative `offset` (tail), and `mode` (`lines`, `outline`, `head_tail`, `info`).
  - `write_file` with `overwrite`, `create`, and `append` modes.
  - `edit_file` and `change_lines` with atomic multi-edit (`edits` array), CRLF-aware matching, `expected_replacements`, stale-read protection, and compact context snippets.
  - Paginated `grep_search` (`literal`, `whole_word`, `offset`, `max_chars`), paginated `search_files`, capped `list_directory`, and progressive `execute_command`/`command_output`.
- Built-in 100% free two-way voice pipeline with pure-NumPy silence-aware parallel chunking and per-chunk timeout protection.
- Automatic `ngrok` v3 tunnel management with public-URL health probe and exponential backoff reconnects.
- Docker (`Dockerfile`, `docker-compose.yml`), GitHub Actions CI, and zero-dependency `node:test` test suite.
