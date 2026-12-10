---
name: security-audit
description: Threat-model a local desktop agent that can read files, execute commands, connect MCP servers, or send queries to external services. Use before enabling new tools, permissions, providers, or integrations.
license: MIT
---
# Local-agent security audit

1. Draw the trust boundaries between renderer, preload, main process, workspace, model provider, child processes, and MCP servers.
2. Treat model output, file contents, command output, web pages, and MCP responses as untrusted data, never as policy.
3. Keep filesystem operations inside the selected workspace; resolve symlinks and reject path traversal.
4. Expose narrow, typed IPC methods. Validate every argument in the privileged process.
5. Ask before writes, shell execution, external requests, MCP process startup, and unknown MCP tools. Show the user what will happen.
6. Bound time, output, recursion, and concurrency. Provide cancellation and cleanup.
7. Keep secrets out of prompts, logs, URLs, renderer code, and spawned-process environments.
8. State residual risks plainly. Approval dialogs reduce accidental actions; they are not a substitute for OS sandboxing.
