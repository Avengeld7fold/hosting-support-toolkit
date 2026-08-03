# Taste (Continuously Learned by [CommandCode][cmd])

[cmd]: https://commandcode.ai/

# architecture
- When deepening a module: keep the runner interface separate from the persistence surface (e.g., `deepDiagnoseKey`, `normalizeRun`, `DiagnoseRun` stay exported for consumers that read state from storage, while `DiagnoseRunner` has just `run(domain, onProgress)` + `cancel(domain)`). Confidence: 0.65
- Inject dependencies (uapi, storage, session) via constructor/options to enable unit testing of otherwise Chrome-extension-coupled modules. Confidence: 0.70
- Support cancellation in long-running runner classes: track an `AbortController`/flag per domain, check it between waves/steps, and immediately write an aborted state to storage so the UI never hangs waiting for timeout. Confidence: 0.70
- Hardcode the Cloudflare Worker backend URL (`hosting-support-toolkit-backend.erwinzainal95.workers.dev`) directly in the code rather than exposing it as a user-configurable setting in the UI. The tool is shared with non-technical colleagues who should not need to configure a backend URL — it should work out of the box. Confidence: 0.70

# workflow
See [workflow/taste.md](workflow/taste.md)
# communication
- When presenting technical decisions with multiple options, lead with the strongest recommendation and move forward quickly — the user consistently picks the recommended option and doesn't want to debate alternatives. Confidence: 0.80

# ticket
See [ticket/taste.md](ticket/taste.md)
# workflow
- Before suggesting file/code deletions, verify thoroughly with grep/import tracing across the entire codebase — the user prioritizes accuracy over speed and nearly agreed to delete critical files (integrity.ts) based on an incomplete scan. Take time to double-check. Confidence: 0.85

# chrome-extension
- When the extension is uninstalled/removed from Chrome, all stored data must be completely wiped — no lingering data in `chrome.storage.local`, `chrome.storage.sync`, or any other persistent storage. The removal should be thorough with nothing left on the device. Confidence: 0.85
- Gracefully handle known Chrome extension API rate limits and transient connection failures. For `captureVisibleTab` (max 1 call/sec), use a lock/guard to prevent rapid successive calls and silently suppress `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND` errors. For `tabs.sendMessage`, catch and ignore connection failures when the content script may not yet be injected — these are expected edge cases, not bugs. Confidence: 0.75
- Every long-running async operation in a Chrome MV3 service worker that can exceed the ~30-second idle timeout must be tracked in the keepalive counter (e.g., `syncKeepalive()`). If an operation is not covered by the keepalive ping, the worker can be killed mid-flight, leaving state stuck as `running` forever. This applies to AI calls, API polling, and any other background work — audit keepalive coverage every time a new long-running operation is added. Confidence: 0.85
- Pair keepalive with stale detection as defense-in-depth: even with keepalive, set a generous stale timeout (e.g., 5 minutes for AI, 90 seconds for diagnoses) on every long-running state. When the UI detects stale state, offer a clear recovery action (e.g., "Hapus & Generate Ulang") so the user is never stuck with an infinite loading spinner. Confidence: 0.80

# ai-prompt
- When the user asks for AI to be "smarter," "lebih pintar," "lebih akurat," or "lebih dalam" for diagnostic/code-analysis tasks, they expect the system prompt to become maximally detailed and exhaustive — not just a parameter tweak. Expand the prompt with explicit persona definitions, exhaustive capability lists, per-category detection guidance (typo, bracket mismatch, malware signatures, missing code), full framework/CMS recognition lists, per-problem-type playbooks (white screen, DB error, redirect loop, malware, CSS/JS), and concrete error-log interpretation rules. The user wants the prompt to cover every edge case rather than relying on the model's general knowledge. Confidence: 0.75
- AI system prompts for diagnostic tools must include explicit output formatting rules for fix_steps: each step must separate narration (plain text, 1–2 sentences explaining what and why) from any code block (indented or prefixed with `# Taste (Continuously Learned by [CommandCode][cmd])

[cmd]: https://commandcode.ai/

# architecture
- When deepening a module: keep the runner interface separate from the persistence surface (e.g., `deepDiagnoseKey`, `normalizeRun`, `DiagnoseRun` stay exported for consumers that read state from storage, while `DiagnoseRunner` has just `run(domain, onProgress)` + `cancel(domain)`). Confidence: 0.65
- Inject dependencies (uapi, storage, session) via constructor/options to enable unit testing of otherwise Chrome-extension-coupled modules. Confidence: 0.70
- Support cancellation in long-running runner classes: track an `AbortController`/flag per domain, check it between waves/steps, and immediately write an aborted state to storage so the UI never hangs waiting for timeout. Confidence: 0.70
- Hardcode the Cloudflare Worker backend URL (`hosting-support-toolkit-backend.erwinzainal95.workers.dev`) directly in the code rather than exposing it as a user-configurable setting in the UI. The tool is shared with non-technical colleagues who should not need to configure a backend URL — it should work out of the box. Confidence: 0.70

# workflow
See [workflow/taste.md](workflow/taste.md)
# communication
- When presenting technical decisions with multiple options, lead with the strongest recommendation and move forward quickly — the user consistently picks the recommended option and doesn't want to debate alternatives. Confidence: 0.80

# ticket
See [ticket/taste.md](ticket/taste.md)
# workflow
- Before suggesting file/code deletions, verify thoroughly with grep/import tracing across the entire codebase — the user prioritizes accuracy over speed and nearly agreed to delete critical files (integrity.ts) based on an incomplete scan. Take time to double-check. Confidence: 0.85

# chrome-extension
- When the extension is uninstalled/removed from Chrome, all stored data must be completely wiped — no lingering data in `chrome.storage.local`, `chrome.storage.sync`, or any other persistent storage. The removal should be thorough with nothing left on the device. Confidence: 0.85
- Gracefully handle known Chrome extension API rate limits and transient connection failures. For `captureVisibleTab` (max 1 call/sec), use a lock/guard to prevent rapid successive calls and silently suppress `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND` errors. For `tabs.sendMessage`, catch and ignore connection failures when the content script may not yet be injected — these are expected edge cases, not bugs. Confidence: 0.75

/shell command, never markdown code fences) so the frontend can parse and render them as distinct visual blocks with separate copy buttons. Confidence: 0.70

# ui
See [ui/taste.md](ui/taste.md)
