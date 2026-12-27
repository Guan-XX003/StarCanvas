Local Node.js CLI and stdio MCP clients. They discover a running WanJuan desktop instance from a protected per-launch credential file, skip stale processes or ports, and call a bearer-authenticated HTTP service bound only to 127.0.0.1. The boundary exposes task status, model names, image/video submission, query, wait, and cancel; it does not expose API keys or arbitrary Electron IPC. Project discovery returns IDs and active state only. Creating or opening a project requires a current project binding, an idempotency key and a one-shot projects.manage approval in the desktop app. Generation and export require separate approvals.

The CLI canvas subcommands and six starcanvas_canvas_* MCP tools use the same
portable schema and encoder in bin/starcanvas-canvas.mjs. Read, preview,
apply, preflight, generate and undo use the existing operation service. A
preview returns alias-to-node IDs. Disconnect requires one original edge and
two idle in-scope endpoints. Rewiring is committed as one reviewed plan and
can be undone under the existing state fence. It never grants paid execution.
