# Suggestions & Upstream Ideas for `@sayedhfatimi/convex-fleet`

This document tracks ideas, friction points, and potential enhancements for `@sayedhfatimi/convex-fleet` discovered while building **FleetDeck**. FleetDeck consumes the published npm package `@sayedhfatimi/convex-fleet` directly without modifying its source repo; items here are intended for dedicated upstream `convex-fleet` sessions.

---

## Initial Architecture Observations

1. **Optional / No-Callback Boot Mode (`bootUrlBase`):**
   - Currently `validateOptions` requires `bootUrlBase` to be a valid `http(s)` URL on every `Fleet` instance, and created servers without a callback eventually fire `bootMissed` after `bootDeadline`.
   - For self-hosted / local desktop deployments (where cloud VMs cannot reach `127.0.0.1` unless the user configures a tunnel), allowing `bootUrlBase?: string` to be omitted—or supporting a `"poll"` / `"noCallback"` readiness mode where `tick` refreshes provider server status directly without firing `bootMissed`—would make local-first desktop/CLI integrations even cleaner.

2. **On-Demand Single-Resource Refresh (`refresh(ctx, id)`):**
   - `tick` currently polls pending images and resolves `unknown` rows, while `sweep` checks live provider presence across entire accounts/kinds.
   - An explicit `fleet.refresh(ctx, id)` method (or targeted `fleet.reconcileAccount(ctx, accountId)`) would be very helpful for desktop wake-up syncs and user-triggered "Refresh Status" buttons on individual servers without running a full account-wide sweep.

3. **Multi-Account / Dynamic Account Ergonomics:**
   - Dynamic per-call `new Fleet(components.fleet, hydratedConfig)` works smoothly today because `Fleet.config()` hashes and records config per call. Documenting this dynamic-config pattern explicitly on `convex-fleet.dev` (and confirming any edge cases with scheduled jobs referencing older `configHash` entries after a user edits a firewall/region) would be a great guide for BYOK apps.
