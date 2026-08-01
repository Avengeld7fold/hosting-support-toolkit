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

# ui
- Screenshot censor tool must default to pixel (mosaic) mode, not blur — when the user selects the censor tool, it should immediately be in pixelate mode. Confidence: 0.70
- All buttons must use consistent styling — same visual style across every button so they don't look different from one another. Apply a uniform button design system (size, rounding, colors, padding, states). Confidence: 0.70
- Screenshot filenames (Copy/Save) must use the format `Screenshot YYYY-MM-DD at HH.MM.SS.png` — with spaces around "at", hyphens in the date, and dots in the time. Confidence: 0.75
- Deep Diagnose (AI) results AND Account Scan results must persist and remain visible when the user switches between extension tabs or closes/reopens the popup — completed results from chrome.storage.local should be restored automatically without requiring a re-scan. Confidence: 0.75
- Screenshot annotations and marks must persist when the extension popup is closed and reopened — the screenshot state (with marks/annotations) should only be cleared when the user explicitly clicks "New Screenshot". Confidence: 0.80

