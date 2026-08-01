---
target: extension/src/popup/
total_score: 33
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
timestamp: 2026-07-23T23-58-08Z
slug: extension-src-popup
---
# Critique: Hosting Support Toolkit — Popup UI

Method: dual-agent (A: design-review · B: detect.mjs CLI)
Target: `extension/src/popup/`
Slug: `extension-src-popup`

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 4 | Each module card shows real-time status badge (running/OK/warn/error) with pulse animation during scan. Tab active state unambiguous. |
| 2 | Match System / Real World | 4 | Plain Indonesian throughout. HTTP status meanings, WHOIS explanations, Cloudflare warnings in technician-native terminology. |
| 3 | User Control and Freedom | 3 | Tab state persists across close. Scan cancellable. Missing: no undo on individual module actions. |
| 4 | Consistency and Standards | 3 | Glass card pattern consistent. Border tokens diverge (some `border-slate-800/70`, others `border-white/[0.06]`). 4 detector false positives from JSX ternaries. |
| 5 | Error Prevention | 3 | Domain validation exists. Destructive actions confirmed. Failed modules don't abort scan. No confirmation before closing scan with unsaved results. |
| 6 | Recognition Rather Than Recall | 3 | Module cards have labeled headers. WHOIS tokens have inline explanations. Hidden: propagation/IP checker buried in DNS card bottom. |
| 7 | Flexibility and Efficiency | 4 | Keyboard Enter submits. 10 session tabs. Background scanning survives popup close. PiP mode. Cheat Sheet placeholder injection. |
| 8 | Aesthetic and Minimalist Design | 3 | Polished and coherent visually, but DNS card is a scroll trap. Tools tab is an undifferentiated junk drawer. 7 tabs exceed 5±2 guideline. |
| 9 | Error Recovery | 4 | Module isolation. Specific error messages. AI retry on failure. WHOIS shows error rather than silent blank. |
| 10 | Help and Documentation | 2 | Glossary exists but not contextual. No tooltips on module headers. No first-run guidance. No inline help at scan input. |
| **Total** | | **33/40** | **Good** |

## Design Specificity Verdict

**LLM assessment:** Deeply specific to the "macOS Liquid Glass Console" hosting diagnostic persona — Tahoe Ash palette, SF Pro typography, layered glass material, Indonesian-domain explanations, 19 diagnostic modules. Not category-interchangeable. However, the macOS design language (segmented controls, SF Symbols-style icons, Apple HIG radii) means it reads as "an Apple-designed tool" rather than having an independent brand identity — acceptable for an internal team tool.

**Detector scan:** 4 gray-on-color warnings from `detect.mjs` — ALL false positives from conditional JSX ternaries in ScreenshotTool.tsx and ModuleCard.tsx. No real anti-patterns.

## Overall Impression

A remarkably polished, opinionated diagnostic console with genuine craft. The error-diagnosis guidance is best-in-class — directly serving the technician's moment of need rather than dumping raw data. However, the information architecture strains under its own ambition: the DNS card is a scroll trap, the Tools tab is an undifferentiated junk drawer, and 7 top-level tabs push cognitive limits. Visual design is immaculate; interaction design needs consolidation.

## What's Working

- **Exceptional diagnostic error guidance.** HTTP status codes (403 → "mod_security kena", 520–526 Cloudflare root causes), WHOIS status tokens with Indonesian explanations, redirect loop analysis, Cloudflare SSL warnings — all give actionable next steps, not raw error codes.
- **Session-based multi-client workflow.** Terminal-style session tabs (up to 10), background scanning surviving popup close, PiP mode for multitasking, domain pill persisting across tabs, placeholder injection — purpose-built for a solo technician juggling multiple live chats.
- **Deep progressive disclosure via layered material system.** `glass-card` → `glass-inset` → collapsible `<details>` sections creates clear information hierarchy while keeping dense data one click away.

## Priority Issues

**[P1] DNS ModuleCard is dangerously overloaded.** DNS records table + registration banner + WHOIS with 5 collapsible sections + propagation checker + IP Checker + map + external links = 3–4 screens of scroll. Exceeds working memory (5–7 items at any decision point). **Fix:** Split into "DNS Records & Propagation" and "WHOIS & Registration" sub-cards, or add mini-nav within the DNS card. **Suggested:** `/impeccable layout extension/src/popup/components/ModuleCard.tsx`

**[P1] Tools tab is an undifferentiated junk drawer.** Seven unrelated utilities (Password Generator, Redirect Chain, Auto-Translate, AI Tools, Backup, Settings, Data) stacked without grouping. Settings buried at bottom. **Fix:** Group with section headers: "Client Tools", "AI & Automation", "System". Add mini-nav. Consider moving Settings to header gear icon. **Suggested:** `/impeccable layout extension/src/popup/tabs/ToolsTab.tsx`

**[P1] 7 tabs exceed cognitive ceiling; reference tabs should consolidate.** Cheat Sheet, Glossary, Macros share near-identical UX patterns (search, categories, add/edit). Three tabs for one interaction model adds navigation friction. **Fix:** Consolidate into single "Reference" tab with sub-navigation. Main bar drops to 5 items: Scan, Inspect, Ticket, Reference, Tools. **Suggested:** `/impeccable shape reference-tab`

**[P2] No contextual help for deep features.** DNS propagation checker (buried in DNS card bottom), Deep Diagnose (two buttons, different scopes), IP Blocker (buried in cPanel accordion), PageSpeed (buried in HTTP card) — zero discoverability cues. **Fix:** Add "Apa yang dicek?" tooltips on module headers. First-run empty-state overlay. Surface hidden checkers as peer sections. **Suggested:** `/impeccable onboard extension/src/popup/App.tsx`

**[P2] Inconsistent border token usage.** DESIGN.md specifies `rgba(255,255,255,0.06)` hairline. Reality: `border-slate-800/70`, `border-slate-700`, `border-white/[0.06]` all mixed. Visible mismatch. **Fix:** Audit and normalize to design tokens. **Suggested:** `/impeccable polish extension/src/popup/`

**[P3] No unified summary/verdict after scan.** Results appear as individual module cards with no single view answering "Is the site down, and why?" Technician must scroll through and mentally assemble. **Fix:** Add summary card at top aggregating all verdicts. **Suggested:** `/impeccable shape scan-summary-card`

## Persona Red Flags

**Alex (Power User):** DNS card overload forces scroll-and-scan workflow contradicting "satu klik, satu ringkasan" principle. No keyboard shortcuts for jumping between module cards or expanding/collapsing all.

**Jordan (First-Timer):** Overwhelming feature set without guided first experience. Would default to Scan tab for weeks. Glossary exists but requires manual context-switch — tooltips on cards would teach on the job.

**Sam (Accessibility):** `prefers-reduced-transparency` and `prefers-reduced-motion` supported (✅). DNS propagation flag emojis have no `aria-label`. Collapsible `<details>` need screen-reader verification for expand/collapse state announcements.

## Minor Observations

- All 4 detector `gray-on-color` findings are false positives from JSX ternary operators. No code changes needed.
- Scrollbar, transitions, fonts, border-radius hierarchy all match DESIGN.md specs (✅).
- Logo container uses `rounded-[9px]` — an outlier in the 8/12/14/18/24/30px scale. Minor.

## Questions to Consider

- What if the DNS card had a mini-tab bar (Records | WHOIS | Propagation | IP) instead of one vertical scroll?
- What would the unified verdict card say after a scan — and would it eliminate the need to scroll through all 8 cards?
- Does Reference consolidation actually save clicks, or are Cheat Sheet/Glossary/Macros different enough to justify separate tabs?
- What if the first-run experience showed a single prompt — "Masukkan domain client" — with other tabs disabled until first scan?
