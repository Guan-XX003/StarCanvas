Model and API configuration, upload settings, data management, extension tools, generation preferences, themes, and application behavior.

Unified API inputs update their current row by stable id using immutable
functional state updates. The model-settings autosave owner participates in
normal desktop close, drains older local writes, commits the latest snapshot,
and verifies reliable keyed readback before acknowledging. Failure retains the
window through the existing close registry; no model network call is made.
In-chat configuration uses the same model-settings writer, not a parallel
settings store. commitConfigurationPatch cancels/drains older debounces, guards
the exact reviewed snapshot, persists/readbacks the normal settings keys and
only then publishes to the ordinary React owners. A racing manual edit or an
unreliable save becomes uncertain and blocks stale autosave/close acknowledgement
instead of silently overwriting or automatically repeating the write.

Models & connections now presents configured models and service connections on
one settings surface. The historical api/models routes select its corresponding
section. Advanced settings retains profile switching, manual protocol and
provider-specific controls, with a route to existing backup/restore ownership.
Opening the assistant passes a local request to enter its chat configuration
mode, not credentials or configuration data.

Reliable settings hydration recognizes versioned neutral catalog initialization.
Model lists and saved connections are not seeded or upgraded from a bundled
provider catalog. A selected Jixin template applies an additive reviewed patch
through the same readback-verified writer; it does not set default IDs or
overwrite keys, existing bindings, or nonselected profiles.
