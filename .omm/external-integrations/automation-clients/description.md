Local Node.js CLI and stdio MCP clients. They discover a running WanJuan desktop instance from a protected per-launch credential file, skip stale processes or ports, and call a bearer-authenticated HTTP service bound only to 127.0.0.1. The boundary exposes task status, model names, image/video submission, query, wait, and cancel; it does not expose API keys or arbitrary Electron IPC. Project discovery returns IDs and active state only. Creating or opening a project requires a current project binding, an idempotency key and a one-shot projects.manage approval in the desktop app. Generation and export require separate approvals.

The CLI canvas subcommands and fifteen starcanvas_canvas_* MCP tools use the same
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

The main-process canvas-workflow coordinator accepts external run and resume
intents through the existing operation service. It shares the caller key
namespace, compiles a new-node DAG and serializes normal guarded project,
read, preview, apply, generate and export requests. Child approvals stay in
the App. An internal renderer observation checks the frozen plan inputs,
task submission ID, project, node and result readiness before advancing.
Only a recorded failure permits a revision-bound, newly approved retry.
Expired, invalidated, rejected and ambiguous runs never schedule more work.
The volatile parent receipt and all steps share a ten-minute upper bound.

Six additional commands request scoped resource metadata, favorites, display
names, local checkpoint capture, listing and copy restoration. All require
single-action desktop approval, including list requests. Library handles are
window-local weak references. Neither raw storage keys nor file URLs are
returned. Application library actions are owned by the renderer dispatcher.

Settings > Basic exposes a trusted agent-connection IPC with fixed actions:
copy a same-profile stdio configuration, probe status plus completed project
listing, or save a Doubao Work skill / WorkBuddy connector ZIP after a native
save dialog. The renderer cannot choose executables, environment or requests.
The profile path is local-only. No credential file content is included.
The app uses its own Electron runtime in Node mode. The standalone skill can
also use an authorized local Node host. CLI connect prints a configuration and
doctor checks readiness and project readability without returning receipts.
No remote listener, automatic registration or new operation grants are added.

Local skill setup adds profile discovery and single-profile installation to
the trusted IPC. Paths are resolved again in the main process after a local
MCP readiness check. No caller-supplied file paths or commands. A private
SKILL.md and platform launcher use Electron in Node mode. Existing custom
content is never replaced. CLI tools/call share the MCP registry and dispatcher.
Completed project-list reads can record an in-memory, client-labelled timestamp
for diagnostics only. This tag never authorizes a request or verifies identity.
