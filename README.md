# MarketTicker v0.2.2
A Windows 11-inspired GNOME Shell market ticker with a native popup watchlist, green/red changes, intraday sparklines, rotation and settings. Not affiliated with Microsoft or Yahoo.

## Screenshot

![MarketTicker v0.2.2 on the Ubuntu bottom dock, showing the Dow Jones price, daily percentage change, and translucent red intraday trend line.](docs/screenshots/dock-ticker.webp)

*MarketTicker running on Ubuntu with the background trend line and price display enabled.*

## Install from GitHub

Once the repository is published, authenticate with GitHub for private repository access (`gh auth login`, then `gh auth setup-git`) and run:

```bash
sudo apt install git python3 libglib2.0-bin
git clone https://github.com/jerryrelmore/marketticker.git
cd marketticker
./install.sh
```

For updates, `git pull --ff-only && ./install.sh`. The installer rebuilds both variants from your checked-out source and installs the appropriate one. Log out and back in after updates to ensure GNOME reloads the code. Settings persist.

## GitHub release automation

The initial repository bootstrap is `bash bootstrap-github.sh` (private by default; pass `--public` only if you want public access). It requires an authenticated GitHub CLI with repository and workflow write permission, and configured Git author details. It initializes Git, pushes `main`, and pushes the version tag. For a subsequent release, update `VERSION` and the integer extension version in `build.py` as appropriate, commit, push main, then `git tag -a vX.Y.Z -m 'MarketTicker vX.Y.Z' && git push origin vX.Y.Z`. The workflow tests and builds on pushes and pull requests and publishes both ZIPs, a universal tarball and SHA256SUMS on matching tags. GitHub Actions must be enabled. No personal access token is stored in the repository.

## Install on Ubuntu
Extract the outer archive, open a terminal in the extracted directory and run `./install.sh` (no sudo). The installer selects legacy (GNOME 42–44) or modern (45–50). Log out/in if the extension is not recognized, then run `gnome-extensions enable marketticker@local`.

Manual installation: `gnome-extensions install --force dist/marketticker-modern.zip` (replace modern with legacy for GNOME 42–44), log out/in and enable as above. Preferences: `gnome-extensions prefs marketticker@local`. ## Bottom dock integration (experimental)
The default location is now the bottom Ubuntu Dock (also supports compatible Dash to Dock layouts). Set Ubuntu Settings > Appearance > Dock > Position on screen to Bottom. The ticker appears at the left end by default; choose Right or Top panel in MarketTicker preferences. The original panel item is hidden only while the dock widget is attached. If the dock is absent, vertical or has an incompatible actor structure, the top panel is used automatically. The extension retries detection every two seconds, handles dock recreation, and does not modify dock files or app favorites. Every compatible bottom dock receives a synchronized ticker with its own popup. To show the dock on all screens, enable the all-displays setting in Ubuntu Dock. Monitor connections, disconnections and dock recreation are detected automatically; quote requests are shared across monitors. Clicking the native button opens the watchlist upward. Autohide is delegated to the dock. Crowded docks or small icon sizes may affect layout; the integration relies on private dock actor names and is not runtime-certified across GNOME 42–50.

## Background trend line
A translucent, line-only intraday chart appears behind the ticker's foreground labels, on every dock and the top-panel fallback. It uses the same five-minute prices as the watchlist popup and follows the active rotating symbol. Green/red indicates a gain/loss relative to the previous close; unchanged quotes are neutral gray. In Taskbar appearance, toggle Background trend line or adjust Trend line opacity (10–80%, default 35%). Enabled by default. The chart hides when fewer than two prices are available; stale quotes retain their last chart and existing stale marker. No extra network requests or animation loop.

Defaults: S&P 500 (^GSPC), Dow Jones (^DJI), Nasdaq (^IXIC); 10-second rotation; 5-minute refresh; left position. Change symbols, rotation, refresh, price visibility and panel placement in settings. Maximum 12 symbols. Select ticker to open the watchlist. Refresh manually from its menu. Prices are in quote currency (index points may be labeled USD by provider); movement is relative to the previous session close. Asterisk/stale indicates a refresh failed and the last successful in-memory quote is retained. Quotes are not guaranteed live, and the provider may rate-limit or change its unofficial API. No API key; HTTPS sends your configured symbols to Yahoo Finance. No trade execution or financial advice. The widget retains quotes only while enabled; settings persist via GSettings.

## Troubleshooting
- `gnome-shell --version`
- `gnome-extensions info marketticker@local`
- `journalctl --user -b -o cat | grep -iE 'marketticker|JS ERROR'`
- For initial installation/upgrade, logout/login (required on Wayland if Shell hasn't loaded the updated files). Do not disable extension version validation.
- Network check: `curl -i 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=1d&interval=5m'` (may return HTTP 429/403; cached data is displayed if available).
- Uninstall: `gnome-extensions disable marketticker@local; gnome-extensions uninstall marketticker@local`.
- Reset preferences if desired: `dconf reset -f /org/gnome/shell/extensions/marketticker/`.

## Source/build
Python 3, `glib-compile-schemas` (Ubuntu package `libglib2.0-bin`) and Node.js for tests. Run `python3 build.py` and `node test.js`. The two installable extension archives are generated in dist/. Run `bash check.sh` for automated checks. Run `bash package.sh` to generate release assets locally. JavaScript syntax, GSettings compilation and quote parsing are checked; actual GNOME session compatibility and network availability need desktop integration testing. Source is provided for inspection and adaptation.
