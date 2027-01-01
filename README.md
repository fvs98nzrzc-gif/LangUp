# LangUp

English | [简体中文](README-zh-cn.md)

> A cross-platform **GUI** tool that **downloads → verifies → installs → configures PATH** for programming language compilers and toolchains in one click.
> Supports **Windows / macOS / Linux**. Built with Electron + Node.js. MIT licensed.

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue)
![license](https://img.shields.io/badge/license-MIT-green)

## What it does

Open the window to a clean list of toolchains (minimal design; **dark / light theme** follows the system by default and can be switched from the top-right corner). Click "Install" and LangUp automatically:

1. Picks the official package for your **OS and CPU architecture**;
2. **Downloads** with streaming progress and **SHA256 verification** whenever an official checksum is available;
3. **Extracts / silently installs** into a single directory, `~/.langup/toolchains/`;
4. **Configures PATH** (user-level environment variable + broadcast on Windows; managed shell rc blocks on Unix);
5. Tracks install state, with **uninstall**, an **environment doctor**, and **PATH script export**.

## Supported toolchains

| Name | Description | Windows | macOS | Linux |
|------|-------------|---------|-------|-------|
| `gcc` | C/C++ (GNU) | WinLibs MinGW-w64 | Homebrew | System package manager |
| `clang` | C/C++ (LLVM) | Official LLVM installer | Homebrew / Xcode CLT | System package manager |
| `rust` | Rust | rustup | rustup | rustup |
| `go` | Go | Official archive | Official archive | Official archive |
| `node` | Node.js (with npm) | Official archive | Official archive | Official archive |
| `zig` | Zig | Official archive | Official archive | Official archive |
| `java` | Temurin JDK 21 | Official archive | Official archive | Official archive |
| `python` | Python | Official installer | Homebrew | System package manager |

> `go / node / zig / java / rust` use official archives on all three platforms — **no admin rights required**.
> `gcc / clang / python` go through the system package manager on Linux/macOS and may need elevated privileges.

## Quick start

Requires **Node.js 18+** (20/22 recommended).

```bash
# 1. Install dependencies
npm install

# 2. Launch the GUI
npm start
```

> **Note for networks in mainland China**: the Electron binary can be slow to download from GitHub. Use a mirror instead:
> ```bash
> # Windows (PowerShell)
> $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install
> # macOS / Linux
> ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install
> ```
> If `ELECTRON_RUN_AS_NODE=1` is set in your environment, unset it first — otherwise Electron degrades to plain Node and no window will open.

## Packaging

```bash
npm run dist:win     # Windows: NSIS installer + portable
npm run dist:mac     # macOS: dmg + zip
npm run dist:linux   # Linux: AppImage + deb
```

Artifacts land in `release/`. Cross-platform builds usually need to run on the target OS (or via CI).

## CLI / tests

The install engine is decoupled from the UI and can be tested on its own:

```bash
npm test                            # unit tests (offline: version parsing / PATH / extraction / state)
node scripts/smoke.js node          # headless smoke: real install → version probe → uninstall round-trip
node scripts/preview-shot.js out.png dark   # offscreen UI screenshot (dark | light)
```

## How it works

- Install root: `~/.langup/` (override with the `LANGUP_ROOT` environment variable)
  - `toolchains/<name>-<version>/` — files of each toolchain
  - `state.json` — install state
  - `env.sh` / `env.fish` / `env.ps1` / `env.cmd` — generated PATH scripts
- PATH configuration:
  - **Windows**: writes the user-level `Path` and broadcasts `WM_SETTINGCHANGE`; newly opened terminals pick it up immediately.
  - **Unix**: idempotent managed blocks in `~/.profile`, `~/.bashrc`, `~/.zshrc` and the fish config that source `env.sh`.
- Uninstall removes only what LangUp installed (its directories and PATH entries); nothing else on the system is touched.

## Project layout

```
src/
  core/            Pure Node.js install engine (unit-testable, headless-capable)
    platform.js    OS / architecture detection
    net.js         Downloads (retries / progress / SHA256 / inactivity timeout)
    extract.js     zip / tar extraction
    registry.js    Toolchain registry + version resolution
    state.js       State persistence
    pathenv.js     PATH / environment configuration
    pkgmanager.js  System package managers
    installer.js   Install / uninstall orchestration
  main.js          Electron main process + IPC
  preload.js       Secure bridge
  renderer/        UI (index.html / styles.css / app.js)
test/              Unit tests
scripts/smoke.js   Headless smoke test
scripts/preview-shot.js  Offscreen UI screenshots
```

## Security notes

- All downloads come from **official sources** (go.dev, nodejs.org, ziglang.org, Adoptium, rust-lang.org, official GitHub releases, python.org).
- SHA256 verification whenever official checksums are available; atomic writes with automatic retries on failure.
- The UI runs with `contextIsolation`; the renderer never touches Node APIs directly.

## License

[MIT](./LICENSE)