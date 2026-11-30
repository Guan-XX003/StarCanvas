Agent conversations, multimodal attachments, knowledge imports, long-term memory, agent configuration, and reusable workspace templates.

Final phase-two status: all three source-macOS milestones plus the inspected
portable tests are accepted in docs/ASSISTANT_STAGE_TWO_ACCEPTANCE.md. The
incremental descriptions below retain their milestone-specific coverage, not
remaining whole-phase gates. Internal assistant operations, CLI and MCP share
the application-operation host/dispatcher, policy and public protocol registry;
the original workspace repository remains the sole conversation-storage owner.
Formal App replacement, packaged/Windows native and release are separate.

Phase 2 connects the default assistant to one renderer session controller and
the main-process encrypted role/session repository through trusted IPC. The
first-phase chat/action controller displays the SAME selected session as a
robot float or full workbench. Async setters retain their owner ID; delayed
replies cannot cross into a new selection. Switching waits for encrypted writes
and gates input. Create/select/rename/archive/restore and normal macOS source
App restart are accepted, along with seven themes and three languages.

Original agent-keyed records remain intact behind the compatibility entry.
Their JSON definitions/history now import idempotently into encrypted role and
session snapshots after reliable settings hydration. Repeated import does not
overwrite new edits. Role editor saves encrypted revisions, not the old agents
array. Custom text roles execute through the original request builder using
their manual binding, output mode, knowledge and session-specific history.
They never silently switch to DeepSeek. Memory defaults to the session; explicit
role sharing is available. A renderer abort controller and bounded custom queue
own each custom request; trusted main-process leases own its persisted state.

Actual source Mac tests passed custom text/memory, two independent conversations,
Stop A preserving B, role edits, original-data preservation and normal process
restart without DeepSeek credentials. Encrypted media import, independent
drafts, history reattachment and normal Mac source restart now also passed
against fake providers. Request bytes were verified for images and the existing
Gemini inline-video schema; live provider capability is not claimed. Attachment
limits/help follow the current themes, locales and compact layout.

The role editor now translates fixed labels directly with a language subscription
and skips DOM translation of private content. New roles are staged until save;
cancel creates no record. Model changes preserve explicit API bindings, missing
configured models remain visible, and zero temperature survives. Semantic theme
surfaces replace hardcoded navy overlays. Session project binding is explicit,
does not share project content, and is refused during an active request.

Queue/running/interrupted labels reflect persisted task state. Native sends use
one owned, non-overlapping read loop only while outstanding; status read failure
never replays a model request. Workbench password backup/confirmation restore
uses the existing portable encryption/save path, with remapped encrypted copies
and one catalog publication. Duplicate import never overwrites edits or moves
the selected conversation. The legacy backup dialog discloses its separate scope.

Milestone one is accepted for source macOS within documented limits; full
packaged/Windows and every legacy/media combination are not implied. Controlled
canvas plans and shared CLI/MCP authorization remain milestones two/three, not
part of this acceptance. See docs/ASSISTANT_WORKSPACE.md for the requirement
audit, receipts and corrected QA directory-isolation deviation.

Milestone two now adds a scoped planning mode inside this same chat composer.
The default role uses the existing restricted Harness send; custom roles use
their existing provider builder with a shared pure canvas-proposal contract.
Planning keeps role prompt/knowledge but does not send chat attachments or use
remote long-term memory. Each workspace view owns its transient controller,
scope, preview and edits; delayed results stay with the original conversation.
Field edits require revalidation, and only direct confirm/undo buttons call
the real canvas owner. Original project names are local display metadata, not
model context. Restart restores ordinary history and canvas data, never plan
authority. Source Mac custom-role preview/edit/apply/undo, seven themes, three
locales, compact view and two normal restarts passed against loopback fakes;
that increment alone did not establish external authorization or final M2 acceptance.

The shared client observes project changes for every loaded session and expires
scope/request/preview/applied controls permanently, not only as a temporary
display projection. Returning cannot make an old confirmation look valid;
delayed model replies cannot revive it. A collapsed localized preflight panel
shows only local field readiness and never generation authority. Actual default
Harness source GUI now verifies confirmation, existing edits/layout, undo,
manual conflicts and project changes; the hidden automatic-fit SVG defect is
now reproduced/corrected and milestone two is source-Mac accepted. See the
contract's enumerated receipts, not an overall
console-health claim.

Phase-three confirmed generation messages retain strict non-authorizing task
pointers through the existing encrypted workspace presentation. Plans/reviews
and operation handles remain volatile. History cards use the original bounded
task projection, lazy visible observation and shared read coalescing. A separate
media.export review/approval invokes the normal output owner and enables local
image/video/audio preview only after accepted save. Exact-task diagnostics fill
the selected conversation's editable draft, retain selection/draft race checks,
and never send raw error bodies or auto-approve a corrective generation.

Custom-role Chat/Responses/Gemini replies can now consume actual SSE through
the original sender. The shared parser emits text only, excluding reasoning,
tool arguments and raw error objects; explicit protocol terminals determine
completion, not progress animation or connection EOF alone. Live text is
session-owned volatile state, emitted at most about every 40ms, with no per-token
encrypted writes. Interrupted text persists once as an incomplete model quote,
never as canonical completed history or an actionable proposal. Selected-session
scroll-follow respects reading older content. The pinned Harness SDK still
settles whole messages; main-owned official inference now taps actual SSE bytes
for a separate volatile preview. A non-overlapping 80ms revision poll follows
only the caller's request and does not decrypt history per token. Failure does
one final progress read and preserves a single incomplete model quote; success
still waits for the normal SDK/repository commit. Structured canvas planning
does not publish partial JSON as suggestions. Duplicate sends cannot clear a
live preview or consume another turn's progress.

Workbench role/session items keep their minimum height inside bounded scroll
lists. Selecting a role scrolls only its list to make the selection visible;
compact layouts do not shrink six roles into clipped miniature rows.

Phase-three history navigation mounts at most 24 presentation records per page,
retaining original absolute indices/item identity for existing confirmation
fences. Earlier/later/latest and explicit literal text/attachment-name search
can reach the full history without truncating its encrypted data or model
context. Queries are component memory only, not plaintext indexes or model
requests. Session-name filtering is deferred and memoized per role/archive view.
Archive preview reads the original encrypted record without selecting or
restoring it, presents paged plain history without task/action authority, and
fences late reads on close. Only the separate Restore control unarchives it.
Reading upward inside the latest page freezes its absolute start when a reply
arrives; a separate Latest control opts back into following. Scoped layout
adjustment keeps selected roles and sessions visible without scrolling chat.
Archive search Escape restores focus before unmounting its input; Tab remains
inside the preview and close returns focus to the original session control.

Attachment cards show identified image/video type and size, explicit local
preview, draft removal and historical reattachment. Import progress/errors are
owner-scoped volatile metadata; a mixed failure retains earlier added files,
and saved-not-sent copy is cleared when a custom turn begins. Preview uses only
the trusted encrypted-media route, never an arbitrary file reader/upload. Late
reads and old decode events cannot replace a newer preview; Blob URLs are
disposed on close, replacement or decode failure. Native video controls retain
Tab behavior through boundary focus guards rather than a blanket Tab trap.

The collapsed Setup and examples surface distinguishes assistant credentials,
custom-role bindings and local image/video configuration. Its explicit local
check uses the canvas owner's existing non-mutating factory/capability/API
presence probes and reports only counts plus default presence flags, never
network/balance validation. Examples append bounded editable request text to
the owning draft and do not create nodes, share content or call a model.

The November 17 assistant interface shares Chat / Configure API / Diagnose
navigation between the floating panel and full workbench. Role selection and
session overflow menus replace permanent editing toolbars. The existing
workspace client remains the sole encrypted role/session owner; view switches
retain session drafts and chat scroll, with bounded history/search still
available contextually. All interface surfaces use the same semantic theme
tokens and 12/14/16/20 typography scale across seven themes and three locales.

assistant-service-setup validates local image/video/Jimeng/music/text fields,
then presents a separate explicit review. onPrepareService delegates to the
normal app settings owner to append an independent provider and new model
bindings, retaining existing manual channels, same-name bindings and protocols.
The next settings step still confirms the actual request protocol; field checks
and configuration submission do not prove connection, balance or generation.
Jimeng continues through its dedicated settings, not a guessed generic video
request. Initial DeepSeek account/key connection opens this setup; it remains
skippable. Settings handoffs provide an explicit return to the assistant.

assistant-diagnosis uses the existing scoped task reader and only its allowlisted
metadata. A selected local snapshot is volatile and owner-scoped; analysis fills
the original editable chat draft after a fresh exact-task read, never sends or
retries automatically. Ambiguous task IDs are excluded from selectable rows.

useAssistantAvatar stores a non-secret device-local appearance preference only:
PNG/JPEG/WebP with a 512 KiB input bound, raster decode, 128px PNG re-encoding and
no arbitrary URL/path/SVG. The launcher, header and replies use the same local
image. It is not uploaded, placed in model context, or stored in project files.

useAssistantDesktopWindow moves only this existing assistant presentation into
a real native desktop window via createPortal. Its session controller, encrypted
repository, streamed turns, drafts, API settings owner and canvas authority stay
in the original renderer. A child stylesheet/theme observer follows the owner's
semantic tokens and language without mounting the App again. Desktop mode uses
compact chat, native move/resize, optional pin, show-main and return-to-canvas.
Role editor focus handling uses the element's ownerDocument in either surface.
The launcher/workbench placeholder focuses the same window rather than opening
another. Closing a presentation neither cancels nor replays a model request.

November 17 in-chat action correction (source candidate, not yet released):
The old service-setup handoff is no longer the default assistant route.
Natural configuration requests enter useAssistantConfigurationChat; isolated
Harness analysis proposes a bounded multi-model configuration, asks follow-up
questions and optionally reads public docs only after separate consent. The
same chat holds a private credential field/existing-channel selector and an
opaque review ticket. Model replies cannot save, navigate or self-approve.
assistant-configuration validates original and normalized protocols, then the
trusted review button commits through use_saveApiModelCloudSettings's existing
writer. It drains older saves, guards current state/selection, verifies reliable
readback, publishes normal model/channel/protocol/global-preset state and offers
conflict-checked undo. Unknown outcomes block duplicate writes and stale autosave.
No key enters model context/history/project/diagnostic metadata; common credential
patterns are rejected before new composer drafts are persisted (best effort).
The previous manual settings and Config Butler remain compatible views, not new
independent data stores. Specific provider generation remains unverified by field
validation. Jimeng is configured with its actual supplied video protocol, never
a model-name guess or a silent change to the separate Tianji account service.

Natural failure inquiries and the assistant's diagnosis entry open local scoped
task inspection inside this same chat. Configuration-reference issues are a
separate local check, never asserted as the cause of a task failure. Selection
and draft fences on explicit model analysis remain in place; no automatic retry.
Natural canvas requests enter the existing shared operation planner/review and
safe undo.
This is not arbitrary code, unrestricted file access or every specialized node
parameter: prompt/model/parameter edits still use the enumerated canvas contract.

Canvas node failure handoff is a separate renderer-only in-chat entry. The
mounted node hands off the exact failure ID, not its error body or the latest
task for that node. AppRoot's task owner checks the original node and project;
the diagnostic projection reuses the local task status/error classification
and folds in locally verified connection/binding evidence. New attempts stay
distinct even when node, model and prompt are identical. The card does not call
the model, share additional content, open Settings, or grant CLI/MCP authority.
The owner-scoped, volatile review reuses the model settings writer: preview
shows shared-channel versus model-default impact, confirmation fences node
incarnation/project/conversation and configuration revision, then reliably
reads back the write. Undo is guarded by the post-write snapshot and revision.
The local password input is cleared on preview or card replacement.

Repair/save never launches generation. A separate retry review exposes the
original task label and possible charge. Supported standalone interactive
text/image/video requests retain guarded arguments in memory only; changed
inputs/configuration, newer node attempts, prior sessions, uploads and
specialized handlers without replay evidence do not get automatic replacement.

The canvas toolbar presents the existing assistant launcher beside
notifications by default; prior customized positions remain floating. The
legacy Config Butler error toolbar and overlay are no longer mounted. The
global task drawer dispatches the selected exact failed record to the same
chat diagnosis card in read-only mode, without a latest-task fallback or any
repair/retry authority. The bundled guide is accessible from Settings Help or
the assistant menu without a provider account. Explicit how-to questions can
show a local chapter excerpt and deep link without an inference request.

Relay catalog import is a chat-local configuration workflow, not an operation
exposed to external agents. The reviewed base and key are used only in the
catalog transport; local OpenAPI and explicitly authorized public/document
analysis provide protocol evidence, never write authority. Catalog scans retain
exact IDs across pages. Unknown routes stay out of the canvas list. One
expiring, session/epoch-scoped review uses the existing settings writer and
readback/undo path for the additive channel update.
