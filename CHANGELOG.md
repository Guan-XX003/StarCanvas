# Changelog

## 1.5.1 - 2026-12-28

- Added one-click local skill installation for supported Doubao Work, WorkBuddy, TRAE and Qoder profiles. Client permissions and local execution support are required.
- Expanded CLI/MCP to 32 tools for creating projects, arranging nodes, reviewing workflows, exporting results, managing resources and restoring a checkpoint as a separate copy. Chargeable operations still require confirmation.
- Improved model discovery, canvas interactions and Jimeng video controls.
- This cross-platform build uses the tag v1.5.1-release. Users of the earlier macOS-only 1.5.1 must download the new build manually. macOS uses ad-hoc signing without notarization. Windows is unsigned.

- Unified the canvas failure action and task-list inspection in the assistant. Historical records are read-only; supported live-node repairs require explicit review and confirmation.
- Added a built-in offline user guide in Settings and the assistant menu. Supported how-to questions open the relevant local chapter without a model connection.
- Added read-only relay catalog scanning and reviewed batch import. Same-name models can coexist by connection; existing nodes and defaults are not replaced.
- Consolidated model and connection settings. Existing configurations are retained; first-party templates and the account-managed relay are opt-in.
- Use the matching CLI/MCP archive from this release with the desktop application.

## 1.5.0 - 2026-11-17

- Added a native desktop assistant window with free movement/resizing, optional always-on-top, show-main and return-to-canvas controls. Existing conversations and drafts remain owned by the same encrypted workspace.
- Simplified assistant chat/workbench navigation into Chat, Configure API and Diagnose, with contextual role/session actions and consistent rounded controls, typography and theme surfaces.
- Added local assistant avatar customization and a five-category image/video/Jimeng/music/text API setup guide after DeepSeek connection. Explicit review preserves existing manual channels and request protocols; local checks do not imply connectivity or generation support.
- Added exact-task safe diagnosis summaries for review in the chat draft, without automatic sends or retries.
- Kept native desktop-window close separate from App quit; normal quit saves local owners and freezes both presentation surfaces. No second canvas/controller or plaintext conversation store is introduced.
- Synchronized bundled and standalone CLI/MCP versions to 1.5.0; the existing 14-tool approval model is unchanged.
- Personal-project distribution remains macOS ad-hoc signed/not notarized and Windows without Authenticode signing.

## 1.4.9 - 2026-11-16

- Updated Electron to 42.11.16 for the compromised eMudhra certificate mitigation, and Vite to 8.1.6 for development-server fixes.
- Added a draggable, resizable main assistant with multiple conversations, reusable roles, search, archives, attachments and streaming responses.
- Unified the built-in assistant, CLI and 14-tool stdio MCP server behind the same App-confirmed operation service. Canvas edits, reference imports, generation and result export require explicit approval; fee-bearing generation is not silently retried.
- Added structured canvas planning, undo, task tracking, reference-media workflows and safe result saving through the normal canvas request and polling paths.
- Improved seven-theme and three-language surfaces, long-conversation rendering, session isolation and close-time settings persistence.
- Bundled matching standalone CLI/MCP clients and documentation. Verified isolated macOS arm64 and Windows x64 installation/upgrade flows with synthetic data and local mock model services.
- Personal-project distribution: macOS is ad-hoc signed, not notarized; Windows is not Authenticode signed. Real upstream model compatibility and billing depend on the configured provider.

## 1.4.7 - 2026-08-19

- Fixed stale reviewed Tianji portrait references after switching portraits by using a single authoritative React Flow snapshot, persisted binding revisions, typed reference channels, and fail-closed conflict handling.
- Removed claimed portrait previews and stale source contexts from ordinary Tianji image URLs while preserving legitimate multi-portrait and ordinary-media references.
- Bundled offline CPU Deface in the Windows x64 application without requiring system Python or pip, and added safe ASCII staging so Unicode Windows user profiles can process and save videos normally.
- Preserved the existing Ark official-compatible trusted-asset path and kept ordinary unreviewed images out of the reviewed-portrait channel.

## 1.4.6 - 2026-08-17

- Fixed enterprise-gateway member task routing so Seedance POST polling uses the proxy-fetch path instead of creating duplicate task ledgers or quota reservations.
- Restored managed configuration after account/gateway changes and across App restarts, allowing asynchronous tasks to resume and completed results to be recovered.
- Hardened startup reveal recovery and expanded the Simplified Chinese, Traditional Chinese, and English UI coverage without translating agent response content.
- Kept the project-group close action visible above the canvas toolbar and localized the project-group modal, task drawer, and related confirmation/toast messages.

## 1.4.5 - 2026-08-15

- Rebranded the desktop application, installer, workspace UI, CLI documentation, and release metadata as StarCanvas.
- Kept the existing bundle identifier, local data directories, and `wanjuan` automation commands for seamless upgrades.

## 1.4.4 - 2026-08-14

- Fixed image editor save failures by preparing remote images through the desktop bridge and persisting edited results as project-local media.
- Replaced stale thumbnails, local bindings, and cached context references when an image result is edited.
- Cleared Tianji/Ark reviewed-asset identity after image edits so modified content cannot reuse the original review status.
- Enabled ordinary mouse-wheel zooming inside the image editor.

## 1.4.3 - 2026-08-14

- Fixed reviewed Tianji portrait generation so the final portrait asset ID is sent without leaking the ordinary HTTP preview as an additional reference image.
- Added local display-only preview images for Tianji portrait assets when the upstream service does not provide a preview, without changing reviewed-asset generation semantics.
- Added strict CLI/MCP reviewed-portrait inputs through `--portrait-asset-id` and `portraitAssetIds`; ordinary unreviewed images cannot enter the reviewed-portrait channel.
- Preserved the existing Volcengine Ark official-compatible image review and generation behavior.
- Added a Membership Benefits dialog under My Account covering enterprise model governance, cloud prompt libraries, Jixin relay discounts, beta-code access, and QQ contact details.

## 1.4.2 - 2026-08-13

- Added personal and enterprise cloud prompt libraries with send-to-local, send-to-LAN-team, send-to-cloud, member/invitation controls, permission-aware UI, offline queueing, conflict handling, and cross-workspace copy.
- Updated Jimeng Tianji v2 requests, Bearer authentication, portrait-library compatibility, safe media persistence, and four-mode task control.
- Added the `wanjuan` CLI and MCP Tianji generation controls, including task lookup/wait/cancel and persistent media-result handling.
- Made first launch local-first without forcing account login, kept the splash covering initialization, and made Settings open on My Account.
- Fixed long workspace names, legacy portrait deletion IDs, and narrow-panel layout behavior across macOS and Windows.

## 1.4.1 - 2026-07-23

- Restored the local gateway-owner management state after account sessions are cleared or users sign in again, while rejecting stale local identities after another computer takes over.
- Made the in-app navigation version read directly from the packaged manifest and added a release consistency test so visible and packaged versions cannot drift apart again.

## 1.4.0 - 2026-07-23

- Added production email registration and login, refresh-token rotation, secure local credential storage, account/device management, and an account-aware startup gate.
- Added self-hosted enterprise LAN gateways with signed gateway identity, local configuration mirroring, request proxying, member management, successful-task quotas, usage reporting, takeover, and release workflows.
- Kept enterprise API keys and configuration payloads on the gateway owner's computer while the cloud control plane stores only organization, membership, quota, and gateway identity metadata.
- Fixed global batch configuration switching so model bindings can change without deleting unrelated secondary API configurations; restoring the Jixin preset now switches presets without removing saved custom configurations.
- Moved the Ark trusted-asset badge to the image top-right and retained automatic trusted-asset review for Seedance compatible generation.
- Added uninstall-time local user-data cleanup support and regression coverage for account, secret storage, enterprise gateway, configuration switching, Ark assets, storage, and cross-platform paths.

## 1.3.9 - 2026-07-15

- Added direct Volcengine Ark trusted-asset review for Seedance official/compatible mode, including manual review, automatic review during generation, caching, and `asset://` reference delivery.
- Kept Seedance generation provider selection driven by unified API configurations and model bindings; Ark credentials are used only for trusted-asset review.
- Added a custom blank global configuration that clears API and model identity while preserving saved presets and model parameters.
- Fixed generated video resources remaining on expiring provider URLs by inheriting existing local bindings, retrying local persistence, and switching both playback URL fields to the saved local file.
- Added regression coverage for Ark signing/review/cache behavior, global configuration switching, generated-resource persistence, and storage compatibility.

## 1.3.8 - 2026-07-14

- Isolated the built-in Jixin preset from user-created global batch configurations so APIs, models, bindings, and empty categories are replaced as complete snapshots instead of being merged.
- Separated preset selection from activation and protected rapid configuration switches from stale asynchronous saves overwriting the latest choice.
- Preserved each asynchronous task's original polling URL and matching credentials across configuration switches, preventing historical video tasks from incorrectly refreshing with the currently active provider key.
- Prevented superseded video generations from writing stale progress or results back to the same node, and cleared obsolete error state when a task resumes running.
- Added targeted regression coverage for startup restoration, preset independence, empty-category replacement, rapid switching, restart persistence, and historical task refresh.

## 1.3.7 - 2026-07-13

- Improved large-canvas responsiveness with adaptive full, lightweight, and shell node rendering, stable viewport transitions, and lighter inactive media handling.
- Replaced the canvas context-menu workflow with a compact bottom node-creation dock and restored the empty-canvas creation guidance.
- Added ratio/quality and exact-resolution video parameter modes, improved reference image/video/audio uploads, and expanded configurable protocol support for Grok and Wan 2.7 model families.
- Strengthened Config Butler model-family detection, dry-run validation, error diagnosis, and generated protocol mappings without hard-coding individual user models.
- Migrated Jimeng Tianji settings from preload DOM injection to a native React panel while preserving configuration sync, group IDs, uploads, asset pagination, and the hidden points actions.
- Fixed Tianji portrait previews by refreshing expiring signed asset URLs on panel open and keeping a stable fallback preview when the remote image is unavailable.
- Refined selected states, graphite-theme controls, node prompt placeholders, media result presentation, and task-list deduplication across video, Jimeng, and Wan workflows.

## 1.3.6 - 2026-07-01

- Realigned built-in Jixin defaults with the LConAI/Zhichuang API docs across text, image, video, Tongyi Wanxiang, Suno, TTS, and ASR modules.
- Added Claude Messages, Grok Image, Sora video, and stricter Grok video protocol handling for the Jixin preset.
- Normalized documented Grok video durations, including `grok-video-3` as 6 seconds and `grok-video-3-pro` as 10 seconds.
- Ensured multipart video and image fields respect configured parameter mappings and numeric field types before submission.
- Kept Jimeng/Seedance and Tianji mode protocols unchanged.

## 1.3.5 - 2026-06-29

- Added an official website button next to the in-app update checker.
- Redirected update downloads to the official website.
- Prevented packaged builds from using development-only user data path overrides.

## 1.3.4 - 2026-06-27

- Released official macOS and Windows installers.
- Clarified the project license for noncommercial use.

## 1.3.3 - 2026-06-26

- Optimized graphite theme controls, boundaries, selected states, and hover behavior.
- Added built-in language pack runtime coverage for deferred UI surfaces.
- Improved bundled Deface offline runtime packaging and verification.
- Refined workspace and prompt-template layouts.

## 1.3.2 - 2026-06-24

- Enhanced canvas rendering performance and interaction responsiveness.
- Improved Tianji/Jixin configuration synchronization mechanism.
- Fixed multiple stability issues in workspace and model API handling.
- Optimized bundle loading and desktop patch integration.

## 1.3.1 - 2026-06-23

- Refined workspace team collaboration features with improved project sharing.
- Enhanced Tianji API call logic with better error handling and retry mechanisms.
- Fixed workspace project loading issues on initial launch.
- Improved desktop patches for cross-platform compatibility.

## 1.3.0 - 2026-06-22

### ✨ Major Features

- **Workspace & Team Collaboration**: Added full workspace management system with team project sharing, member management, and cross-device synchronization.
- **Offline Toolpack Management**: Introduced integrated extension tool installer supporting ffmpeg, Qwen-TTS, Real-ESRGAN, Deface, and uv/Python runtime.
- **Enhanced Boot Themes**: Refined application startup experience with improved theme loading and initialization flow.

### 🛠️ Improvements

- Added workspace team management module (`workspace-team.cjs`) with 512+ lines of collaboration logic.
- Integrated external tools manager (`external-tools.cjs`) with 308+ lines of cross-platform installation support.
- Enhanced desktop patches with 968+ lines of new functionality for workspace and offline tools.
- Added comprehensive offline toolpack documentation for Windows x64 requirements.
- Improved bridge API with workspace-related IPC handlers.

### 📦 Technical Updates

- Expanded bundle size with 487+ lines of new rendering logic.
- Added boot theme preview documentation (`boot-sand-preview.html`).
- Updated package version to 1.3.0 across all manifests.

## 1.2.18-3 - 2026-06-19

- Added a first-install-only built-in Jixin global model configuration preset with an empty token.
- Kept the built-in Jixin preset parallel to user/imported Config Butler global configs so users can switch configs without overwrites.
- Protected existing upgraded users by skipping built-in preset injection when any user model/API/global config already exists.
- Synced Jixin unified API token/base URL into Jimeng Tianji mode and ensured Tianji portrait upload obtains a group ID before upload.
- Added Jixin-compatible image, Gemini image, video, and Suno music protocols for the built-in preset.
- Improved locked Tianji mode settings layout and moved settings navigation groups into the requested order.

## 1.2.18-2 - 2026-06-18

- Fixed downstream nodes missing upstream reference images/videos after switching global unified API configs.
- Normalized local file, `file://`, and Windows/UNC media paths before reference media is passed to downstream image, video, and multimodal text requests.
- Made model-level protocol bindings take priority over unified API format overrides so reference field mappings such as `image` and `input_reference` are preserved.
- Normalized Config Butler generated global API configs with automatic protocol format defaults.
- Published supplemental macOS and Windows release packages for 1.2.18-2.

## 1.2.17 - 2026-06-17

- Added a copy action for user messages in the Agents chat view.
- Fixed Windows extension-tool installation failures caused by PowerShell `Expand-Archive` argument binding.
- Reused the corrected archive extraction path for uv, Qwen-TTS source archives, ffmpeg, and Real-ESRGAN packages.
- Updated Qwen-TTS runtime dependency pins to satisfy `qwen-tts==0.1.1`.
- Published macOS and Windows release packages for 1.2.17.

## 1.2.16 - 2026-06-17

- Improved extension tool installation with bundled/portable runtime lookup and managed per-user tool installs.
- Added cross-platform fallback installers for uv/Python, ffmpeg, Qwen-TTS, Deface, and Real-ESRGAN where possible.
- Added extension install logs to help diagnose missing dependency or environment failures on macOS and Windows.
- Published macOS and Windows release packages for 1.2.16.

## 1.2.15 - 2026-06-17

- Fixed imported external asset paths becoming invalid on Windows.
- Added the first-run default unified API config named Jixin with `https://newapi.guancn.uk` and an empty token.
- Removed the Recommended Relay module below Current Version.
- Published macOS and Windows release packages for 1.2.15.

## 1.2.14 - 2026-06-15

- Added the One-stop Center in model services with an embedded browser entry for the configured relay portal.
- Added a Recommended Relay section under Current Version so relay URLs are discoverable without shipping them as active default model/API configuration.
- Removed bundled default model/API presets from the visible configuration defaults while preserving manual setup through the configuration manager.
- Added a show/hide toggle for the Jimeng Tianji Authorization Token field.
- Published macOS and Windows x86 release packages for 1.2.14.

## 1.2.13 - 2026-06-11

- Fixed Jimeng/Seedance video nodes sometimes showing the first generated result after a later generation completed.
- Cleared stale local project media bindings when video generation starts, completes, or is refreshed from the task list.
- Made project reopen and global task recovery treat the latest completed video task as authoritative instead of reviving older local media bindings.
- Synced the fix into the macOS app build and updated the desktop package version to 1.2.13.

## 1.2.12 - 2026-06-10

- Fixed Jimeng/Tianji video nodes reopening with stale earlier results after multiple generations on the same node.
- Made completed Tianji, Seedance, Tongyi, and generic video task refreshes write the latest result directly back to the source node.
- Fixed async image task refreshes so recovered image URLs update the canvas node, not only the task list and resource library.
- Added background recovery for pending async image and Suno/audio tasks after reopening the app.
- Added a refresh action inside the Tianji portrait-library picker so newly uploaded portrait assets can be pulled into the node picker without visiting Settings.

## 1.2.11 - 2026-06-09

- Fixed video generation nodes reopening with expired cloud URLs even when completed results had already been saved into the local resource library.
- Made completed task-list refreshes prefer local resource-library copies instead of overwriting nodes back to remote result URLs.
- Corrected missing local media detection so stale paths from older machines are no longer treated as valid files.
- Published a supplemental macOS release package on top of the 1.2.10 release line.

## 1.2.10 - 2026-06-08

- Added Windows release packaging for x64 and x86/ia32 alongside the macOS arm64 build.
- Published GitHub Release assets with macOS and Windows installers plus auto-update metadata.
- Updated the desktop package version and in-app version display to 1.2.10.
- Refreshed the public README and product screenshots for the cross-platform release.

## 1.2.9 - 2026-06-06

- Improved large-canvas rendering responsiveness with lighter visible-node rendering, canvas interaction load shedding, media lazy handling, and throttled progress updates.
- Improved the asset picker UI with clearer selected filter states, roomier layout, default-collapsed mini preview behavior, and better video/audio resource previews.
- Fixed generated video and face-blur video download handling so completed media follows the same save path as other generated results.
- Polished project and settings details: removed storage-status suffixes from project names, added spacing around Backup Center, and kept Backup Center mounted natively in the settings surface.
- Restored the Jimeng node menu icon to the same blue sparkle visual used by the node title.

## 1.2.8 - 2026-06-03

- Added working Simplified Chinese, Traditional Chinese, and English language packs for the core app shell, Personalization settings, and the Assets panel.
- Fixed video editor toolbar clicks so Export Duplicate and layout buttons are no longer intercepted by drag/pan regions.
- Polished the Assets panel filter controls and added invalid-asset cleanup.
- Fixed Seedance/Jimeng node reference upload mode selection so per-node choices no longer snap back to the global default.
- Tianji Seedance reference media uploads now honor the selected node upload channel: temporary public link, Volcengine TOS, custom public host, or Qiniu S3.

## 1.2.7 - 2026-06-03

- Fixed image nodes falling back to the browser's broken-image text when thumbnails or remote image URLs expire.
- Added a Tianji portrait placeholder in Settings when signed portrait preview links are no longer accessible.
- Made Tianji portrait references store a portable preview for the canvas while keeping the portrait asset ID for generation.
- Persist newly generated resources to the local media library when possible, so future resource cards are less dependent on temporary remote URLs.
- Hardened generated-resource persistence against duplicate entries and late async updates overwriting user resource state.
- Patched Qwen-TTS status checks on macOS so the local tool script is normalized before probing availability.
- Refreshed the repository README and package description for a cleaner public project presentation.

## 1.2.6 - 2026-06-01

- Fixed Suno music tasks being marked completed before an audio URL was available.
- Added remote Suno task refresh through `/suno/fetch/{task_id}` so completed audio can be synchronized back to the node.
- Fixed music task records writing the wrong `nodeId`, which prevented task-list refresh from updating the source node.
- Fixed same-node Tianji/Seedance reruns so older completed tasks and previews no longer mirror the new task's running state.
- Improved the resources panel source filters with an all-sources view and clearer generated/external behavior.
- Made favorite models the node-side preferred default without reordering Settings model lists.
