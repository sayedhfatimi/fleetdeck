<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand/fleetdeck.on-dark.svg" />
    <img alt="FleetDeck, a Valeon project" src="./docs/brand/fleetdeck.svg" width="440" />
  </picture>
</p>

<p align="center"><strong>Multi-cloud compute on your desktop.</strong></p>

<p align="center">
  <a href="./LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-0B2315.svg" /></a>
  <a href="https://github.com/sayedhfatimi/fleetdeck/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/sayedhfatimi/fleetdeck?color=D8B95A&labelColor=161D19" /></a>
  <a href="https://aur.archlinux.org/packages/fleetdeck-bin"><img alt="AUR fleetdeck-bin" src="https://img.shields.io/aur/version/fleetdeck-bin?label=AUR%20fleetdeck-bin&color=1793D1" /></a>
</p>

# FleetDeck

An open-source, BYOK desktop control plane for multi-cloud compute, built with **Tauri v2**, **React**, **Untitled UI**, **Tailwind CSS v4**, and a **bundled self-hosted Convex backend** powered by [`@sayedhfatimi/convex-fleet`](https://convex-fleet.dev/). **A Valeon project.**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/dashboard-dark.png" />
    <img alt="FleetDeck Dashboard" src="./docs/screenshots/dashboard-light.png" width="960" />
  </picture>
</p>

<details>
<summary>View both Light &amp; Dark themes</summary>

| Light Mode                                                      | Dark Mode                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------- |
| ![FleetDeck Light Mode](./docs/screenshots/dashboard-light.png) | ![FleetDeck Dark Mode](./docs/screenshots/dashboard-dark.png) |

</details>

## Highlights

- **6 Cloud Providers, One Interface:** Hetzner, AWS, Google Compute Engine (GCP), Vultr, Linode, and DigitalOcean.
- **Zero-Trust BYOK:** API keys live strictly in your OS Keyring (macOS Keychain, Windows Credential Manager, Linux Secret Service) and are fetched just-in-time via a loopback secret broker—never written to Convex SQLite.
- **Full `convex-fleet` Showcase:** Direct & failover-region provisioning, catalog & price comparison, advisory availability/quota headroom, resource adoption (`adopt`), reserved IPs, firewalls with one-click presets, SSH key sets, snapshots & image copies, power controls, delete protection, real-time `onEvent` activity, and exact usage/billing estimates.
- **Desktop-First Lifecycle:** System tray integration (close-to-tray + live burn rate), wake-from-sleep reconciliation (`tick` + `sweep.dryRun`), signed automatic updates via GitHub Releases, native currency + optional preferred currency conversion, built-in Sandbox/Demo mode, and System/Light/Dark theming.

## Installation

Download the latest release for your platform from the [Releases](https://github.com/sayedhfatimi/fleetdeck/releases) page:

| Platform | Architecture                           | Format                        |
| -------- | -------------------------------------- | ----------------------------- |
| macOS    | Apple Silicon (`arm64`), Intel (`x64`) | `.dmg`                        |
| Linux    | `x64`                                  | `.AppImage` / `.deb` / `.rpm` |
| Windows  | `x64`                                  | `.msi` / `NSIS .exe`          |

### Arch Linux (AUR)

FleetDeck is published on the AUR as [`fleetdeck-bin`](https://aur.archlinux.org/packages/fleetdeck-bin):

```bash
yay -S fleetdeck-bin
# or
paru -S fleetdeck-bin
```

## Automatic Updates

FleetDeck checks GitHub Releases (`latest.json`) in the background every 30 minutes and verifies every update against its embedded minisign public key before offering a one-click **Install & Restart** (flushing the local Convex SQLite sidecar cleanly before restarting). You can also trigger checks manually under **Settings → Desktop & Sandbox → Automatic Updates**.

## Development

```bash
bun install
bun run stage:sidecar
bun run tauri:dev
```

## Colour themes

Besides FleetDeck's own Valeon theme, **Settings → Appearance & Currency** offers nine popular editor colour themes. Each brings the light and dark variants its project ships; a theme with only one variant ignores the light/dark setting while it's selected. The palettes are mapped onto FleetDeck's interface colours, and some text and accent colours are lightened or darkened (hue kept) for contrast. Contrast is tested for every text colour FleetDeck draws (on the page, cards, menus and dialogs, the sidebar, highlighted rows and bars, badges, callouts, buttons and tooltips) in every variant of the nine themes, and each meets WCAG AA (4.5:1 for normal text), except where FleetDeck's own Valeon theme falls short at the same place. In light variants that is muted text (descriptions, hints, placeholders, footers, and muted text on a focused or hovered row or on the sandbox and update bars), success badges, and error text on its red tint or on the start-up error screen's grey panel, as in Valeon light; in dark variants it is error text and the text on destructive buttons, as in Valeon dark. In those places a theme must reach 4.5:1 or, if it was lower before this check, at least what it had then. Muted text stays clearly dimmer than body text (at least 1.25:1 between them), and placeholder text in text boxes has its own colour. In light variants tooltips are drawn on the theme's text colour, so their background follows it. Credits:

| Theme        | Variants                                        | Source                                                                      | Licence                 |
| ------------ | ----------------------------------------------- | --------------------------------------------------------------------------- | ----------------------- |
| Dracula      | Alucard Classic (light), Dracula Classic (dark) | [draculatheme.com/spec](https://draculatheme.com/spec)                      | MIT, © Dracula Theme    |
| Nord         | Dark                                            | [nordtheme/nord](https://github.com/nordtheme/nord)                         | MIT, © Sven Greb        |
| Gruvbox      | Light, Dark (medium contrast)                   | [morhetz/gruvbox](https://github.com/morhetz/gruvbox)                       | MIT/X11, © morhetz      |
| One Dark Pro | Dark                                            | [Binaryify/OneDark-Pro](https://github.com/Binaryify/OneDark-Pro)           | MIT, © Binaryify        |
| GitHub       | Light Default, Dark Default                     | [primer/github-vscode-theme](https://github.com/primer/github-vscode-theme) | MIT, © Primer           |
| Solarized    | Light, Dark                                     | [altercation/solarized](https://github.com/altercation/solarized)           | MIT, © Ethan Schoonover |
| Ayu          | Light, Dark                                     | [ayu-theme/vscode-ayu](https://github.com/ayu-theme/vscode-ayu)             | MIT, © Ike Kurghinyan   |
| Catppuccin   | Latte (light), Mocha (dark)                     | [catppuccin/palette](https://github.com/catppuccin/palette)                 | MIT, © Catppuccin       |
| Everforest   | Light, Dark (medium)                            | [sainnhe/everforest](https://github.com/sainnhe/everforest)                 | MIT, © sainnhe          |

## License

[Apache-2.0](./LICENSE) — **A Valeon project.**
