Local Node.js CLI and stdio MCP clients. They discover a running WanJuan desktop instance from a protected per-launch credential file, skip stale processes or ports, and call a bearer-authenticated HTTP service bound only to 127.0.0.1. The boundary exposes task status, model names, image/video submission, query, wait, and cancel; it does not expose API keys or arbitrary Electron IPC. Project discovery returns IDs and active state only. Creating or opening a project requires a current project binding, an idempotency key and a one-shot projects.manage approval in the desktop app. Generation and export require separate approvals.

The CLI canvas subcommands and seven starcanvas_canvas_* MCP tools use the same
portable schema and encoder in bin/starcanvas-canvas.mjs. Read, place, preview,
apply, preflight, generate and undo use the existing operation service. A
preview returns alias-to-node IDs. Disconnect requires one original edge and
two idle in-scope endpoints. Rewiring is committed as one reviewed plan and
can be undone under the existing state fence. It never grants paid execution.

The approved media broker resolves one scoped reference only after separate
canvas.media.place approval. The dispatcher validates the current ticket and
both media.input and canvas.edit grants. Only node and plan IDs leave the
renderer. Placement uses the same commit and undo fence as canvas plans.
The planner exposes separate Seedance, speech and music editors. Video
submission uses the existing video hook. Explicit HTTPS speech and Suno
bindings use canvas-sound-generation.ts with one-shot execution, a private
connection, local review, cancellation and project-scoped task updates.
