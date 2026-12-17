# Changelog

## Unreleased

### Fixed

- Open SSH and Copy SSH command offer exactly the key sets a server was launched with, so another server's keys are no longer tried first and can't lock you out. A server launched without key sets, like one you adopted, now connects with a plain `ssh root@<ip>` instead of FleetDeck guessing which key sets it has.
- Without a public boot callback URL, new servers no longer get a boot deadline, so FleetDeck stops recording a "didn't report its boot" event for every server. A server launched before this update can still record it once. With a public callback URL set, nothing changes.
- FleetDeck no longer flashes a dark window at launch under a light theme: the window opens in the theme's own background and appears once the app has drawn itself.
- Right-click menus on server rows and Infrastructure cards open at the cursor; they used to appear some way below and to the right of it.
- Tooltips have a thin border in themes where they would otherwise blend into the page or cards: Nord, One Dark Pro, Solarized dark, Ayu dark and Catppuccin Mocha. Valeon is unchanged.
- The colour swatches in the theme picker have a visible outline on dark backgrounds, so Valeon's dark green no longer disappears.
- Right-clicking selected text in a server row (Instances and Dashboard) opens the app's menu with Copy instead of the row's own menu.

### Added

- "Refresh from Provider" on servers, reserved IPs and images: right-click a row, or use the button in the instance details or on the card, to ask the cloud provider for that resource's current state now. A notification confirms the request or says why it couldn't be made. Right-clicking selected text on a card still offers Copy.

### Changed

- FleetDeck now uses convex-fleet 0.5.0.

## 0.1.3 — 2026-12-17

### Added

- Colour themes: besides FleetDeck's own Valeon theme, Settings → Appearance & Currency offers Dracula, Nord, Gruvbox, One Dark Pro, GitHub, Solarized, Ayu, Catppuccin and Everforest, each with a colour swatch, and the command palette lists them as "Colour theme: <name>". The choice is kept across restarts, and the app's first screen is drawn in it. In the desktop app the window still shows a brief dark frame at launch before that, so a light variant flickers dark for a moment, as Valeon's light mode does today. The System / Light / Dark controls switch between the theme's own light and dark variants; Nord and One Dark Pro ship only a dark variant, so while one of them is selected those controls are disabled with a note saying why. Contrast is tested for every text colour FleetDeck draws in a theme colour (on the page, cards, menus and dialogs, the sidebar, highlighted, focused and hovered rows, the sandbox and update bars, badges, callouts, buttons and tooltips) in every variant of the nine themes, and each meets WCAG AA (4.5:1 for normal text), except where FleetDeck's own Valeon theme falls short at the same place. In light variants that is all muted text, since Valeon light's own muted text falls short everywhere it is drawn (descriptions, hints, table headers and unselected tabs, tertiary buttons, the Quick actions button, placeholders, footers, empty states, and muted text on focused or hovered rows and on the bars), along with success badges and error text on its red tint (callouts, error badges, a hovered destructive menu item) or on the start-up error screen's grey panel; in dark variants it is error text and the text on destructive buttons, as in Valeon dark. In those places a theme must reach 4.5:1 or, if it was lower before this check, at least what it had then. Muted text stays clearly dimmer than body text (at least 1.25:1 between them). The multi-line text box's placeholder has its own colour; the input, select and command palette placeholders use muted text. In light variants tooltips are drawn on the theme's text colour, so their background follows it. To get there, some text colours are lighter or darker than upstream (same hue), and some accents are noticeably darker so text on and in them stays readable: Ayu Light's bright orange buttons with dark text become dark amber with near-white text, and Catppuccin Latte's mauve, Solarized Light's blue and Everforest Light's green are deeper too. Server status colours keep their colour-blind-safe hues. The README credits each theme's source and licence.

## 0.1.2 — 2026-12-14

### Fixed

- Open SSH logs in when many keys are loaded locally or in an SSH agent such as 1Password. FleetDeck now offers only the keys of the server's SSH key sets that it can find, either as a private key in `~/.ssh` or in your SSH agent, including one set with `IdentityAgent` in `~/.ssh/config` such as 1Password's (`ssh -i <key> -o IdentitiesOnly=yes`), so ssh no longer runs out of attempts on other keys first. When it finds none of them, when looking up your agent or ssh config fails, or for servers you adopted, it runs a plain `ssh root@<ip>` as before. Copy SSH command copies exactly the command Open SSH runs, quoted for cmd and PowerShell on Windows.
- Errors from the OS keyring when saving or removing a provider key are shown in Settings instead of nothing.
- GCP service-account keys, and long AWS session tokens and GCP access tokens, can now be saved on Windows, where Credential Manager limits the size of one entry.

### Added

- Adopting confirms itself: a toast when the run starts, and another with its result (what was adopted, that nothing matched, or why it failed), each with a link to the run under Activity. The run list there now shows each run's result.
- "Drift reported" on a sweep explains itself: hover it for the counts per check, or click it for a list of what was reported and why, with a link to those events in the Live Event Stream.

### Changed

- Activity & Sync is split into tabs: Sync & Reconciliation Runs, Resource Adoption Runs and Live Event Stream.
- The Catalog is split into tabs: Synced Server Types and Provider Capabilities Matrix. Its provider filter uses the app's own dropdown.
- Only providers with an API key appear across the app: the Catalog, the Dashboard, and the provider pickers for launching, adopting, failover regions and reserved IPs. In Sandbox Mode the simulated account counts as one. Settings → Providers still lists all six. With none set up, those places point you to Settings → Providers, with a Check again button. Opening Settings → Providers, pressing Check again, and saving or removing a key read the keyring at once, which can show a keyring prompt again. Elsewhere FleetDeck reuses what it last read: if a read failed, background provider calls and returning to the window try again at most once a minute; keys added or removed outside FleetDeck show after Settings → Providers or Check again. The Dashboard shows "n configured" instead of "n/6 providers".
- Adopting is split by what it adopts: Instances has "Adopt Instances" (servers), and Infrastructure has "Adopt Resources" (reserved IPs, firewalls, SSH keys and images).

## 0.1.1 — 2026-12-13

Fixes from testing v0.1.0 on Linux: one copy of the app at a time, working copy and paste, feedback for every action, and server states that match what the cloud says.

### Fixed

- Launching FleetDeck a second time brings the running window forward instead of starting another copy (and a second local Convex backend on the same database).
- Copy and paste work on Linux, including Wayland, by going through the native clipboard. A toast confirms a copy, or explains why it failed.
- Actions are offered only when they make sense for a server's state. Destroyed servers are labelled "Destroyed", are hidden unless "Show destroyed" is on, and offer no actions.
- The server inspector follows the server's live state, so it no longer keeps offering Reboot after the server is destroyed.
- Open SSH keeps the terminal open and shows ssh's error when the connection fails (Linux and Windows), instead of closing the window at once.
- Launching from the AppImage no longer leaks the AppImage's environment into the terminal that Open SSH opens, and your own `PATH` is kept.
- Without a public boot callback URL, servers no longer trigger a false "didn't report its boot" warning.
- FleetDeck installed from the AUR (or another package manager) no longer downloads updates it can't install. It says a new version is out and to update with the package manager.

### Added

- In-app toasts report the result of every server action, success or failure, including Open SSH.
- Snapshots notify you, by name, when they are ready or fail.
- The Activity feed shows a plain-English line for each event, such as "web-1 is running".
- Notifications tell you, by name, when a server comes up, fails or is destroyed. They appear in the app, and as a system notification when the window isn't focused.
- Settings explains how FleetDeck checks that a server is ready.

## 0.1.0 — 2026-12-13

The first release: an open-source, bring-your-own-keys desktop control plane for cloud servers across Hetzner, AWS, GCP, Vultr, Linode and DigitalOcean, built on convex-fleet with a bundled local Convex backend.

### Added

- Provider credentials are kept in your operating system's keyring, never in the app's database.
- Sandbox mode, with a simulated provider, to try FleetDeck without a cloud account.
- Launch a server directly, or through failover regions that try the next region if one is unavailable.
- Adopt servers that already exist in your cloud accounts.
- A command palette (Cmd/Ctrl+K).
- System notifications.
- Reconciliation after your computer wakes from sleep, so the dashboard catches up with what changed meanwhile.
- Custom FX rates, and burn-rate alerts.
- Signed automatic updates.

### Fixed

Same-day re-release fixes, published to the existing v0.1.0 release:

- The Windows installers (NSIS and MSI) now build.
- A portable Windows zip is published.
- A standalone macOS `.app.tar.gz` is published, and macOS automatic updates work.
- `fleetdeck-bin` is published to the AUR.
