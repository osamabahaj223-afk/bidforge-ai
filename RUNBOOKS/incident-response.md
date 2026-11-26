# Runbook: Security & Privacy Incident Response

1. **Detection & Triage (Target: <= 30 min):** Identify alert from `audit_events` (e.g., `security.prompt_injection_detected`, repeated `export.denied`, chain verification failure) or customer report. Assign Incident Commander.
2. **Containment:**
   - If AI provider compromise or prompt abuse is suspected: toggle `provider_configs.kill_switch = true` via Admin Console or DB.
   - If session/key compromise: rotate `SESSION_SECRET` / `FILE_TOKEN_SECRET` (see `key-rotation.md`) and deactivate affected `users.is_active = false`.
   - Preserve evidence: enable `retention_policies.legal_hold = true` for affected tenant(s).
3. **Eradication & Recovery:** Patch root cause, verify `verifyAuditChain()` passes, restore from clean backup if integrity was impacted.
4. **Notification:** Coordinate with Legal/DPO for PDPL / SDAIA / NCA / customer breach notification timelines `[CONFIRM TIMELINES IN CUSTOMER CONTRACT & COUNSEL REVIEW]`.
5. **Post-Incident Review:** Document root cause in `incidents_dsr` and update threat model / tests.
