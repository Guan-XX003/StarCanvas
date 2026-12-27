Combines model IDs, protocol registry entries, API bindings, favorites, provider catalogs, and explicit node choices to resolve a concrete request contract.

`lib/media-model-contract.ts` is shared by image/video canvas controls and generation hooks. Model aliases use `model-binding.ts` in both layers without changing the model sent on the wire. Explicit generation callback channel overrides the node channel, which overrides the model's default API binding. Legacy category-less protocol entries remain supported; explicit image/video categories cannot cross. Video nodes with empty protocol snapshots fall back to live global bindings. Manual task refresh resolves aliases only as a credential fallback, retaining each submitted task's recorded API endpoint/profile.

Image/video API configs can carry `imageProtocolBindings` or `videoProtocolBindings` for per-channel protocol overrides. The existing model/API binding row exposes the category-matching registered profiles; selecting a channel resolves that profile for both node parameters and the generation request. Missing or cross-category explicit channel profiles fail closed before upload/submission. Task snapshots persist the selected video protocol name and immutable poll URL.

Video model-picker clicks resolve the newly selected model through the same channel-aware contract before initializing parameter mode and quality variants. They must not read only the global model protocol binding, which can disagree with the channel used at submit time.

Unrecognized image/video models without a configured protocol fail before uploads or task submission and preserve the existing result. Established built-in recognizers and explicit channel bindings remain authoritative. Direct Volcengine Ark Seedance 2.5 has an official task path only when no explicit channel protocol overrides it; other gateways must declare their own compatible contract.

Single-model configuration analysis records the selected channel ID locally in its result. Application rejects a changed or missing selected channel and a changed source document, retains existing channel names, and updates copies rather than mutating prior React state. Unselected same-URL matches must be unique and names alone never identify a channel. A failed new analysis preserves the previous editable output but disables application until the user explicitly reviews it; existing protocol safety checks still apply.
Jixin managed transport requires a device-local explicit opt-in tied to the
current authenticated account. Electron main substitutes the managed Key only
for an opaque marker on the exact relay origin while that consent is valid.
Login or an empty credential alone does not inject a managed credential.
A saved bound connection owns its URL and key together; request owners do not
borrow an unrelated default key to fill an empty bound connection.
Interactive nodes may opt into an imported relay route identified by channel,
exact provider model ID and capability. This route owns endpoint and protocol
as one unit; existing node and global model bindings remain the legacy path.
An explicit route that can no longer be resolved stops generation instead of
falling back to another connection. Strict relay transport rejects redirects
and bypasses transport retry; catalog metadata requests are read-only.

The welcome screen opens Models & connections directly for editable configurations.
Quick setup reads an HTTPS model catalog via the existing desktop relay transport.
It maps recognized IDs or endpoint hints to local adapters only, never to executable
provider-supplied paths. Discovery does not run a generation. Ambiguous models stay
inactive and unsupported identifiers are counted without display. Template and automatic
imports share an append-only merge followed by the revision-checked settings writer.
Speech and transcription share storage but audio nodes resolve separate model choices
by protocol request type. Run scripts/test-auto-model-connection.cjs for routing and
scripts/test-quick-model-ui.cjs with Electron after build:web for isolated rendering.

Quick setup keeps node families separate from the wire protocol. SD 2.x and
Seedance video IDs use Jimeng across gateways. Muse and other video IDs use the
ordinary video picker. Split mixed saved lists without changing the original IDs.
Audio synthesis, transcription and music use separate task filters. For the
same exact image or video ID on a second connection, keep the original default
and add a channel-local protocol without duplicating the model. Ambiguous catalog
evidence remains pending. Test with test-auto-model-connection.cjs.

Auto-connect preserves literal IDs when classifying prefixed models and shows skipped collisions by output type. For known queued picture routes only, the image node submits one request and polls the same origin. Video transport does not change the output category.
