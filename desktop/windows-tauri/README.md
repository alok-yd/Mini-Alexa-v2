# Mini Alexa Windows Desktop Companion

This optional Tauri 2 app runs on the user's machine; the hosted Render app alone cannot launch native Windows programs.

## Requirements
- Windows 10/11 with Microsoft WebView2 Runtime.
- Rust toolchain and the Tauri CLI (install with cargo install tauri-cli).
- Visual Studio C++ Build Tools with the Desktop development with C++ workload.

## Run or build
From this folder, run cargo tauri dev for development or cargo tauri build to create the installer. Install the resulting MSI or NSIS package from src-tauri/target/release/bundle.

## Pair with Mini Alexa
1. Start this desktop companion.
2. Copy the pairing token displayed in its window.
3. Install/load the Chrome/Edge extension from extension/chrome.
4. Open the extension popup and paste the token into Desktop companion pairing.
5. Return to your Mini Alexa Render page. Desktop tools are then available through the browser extension bridge.

The bridge listens only on 127.0.0.1:47474. A random 64-character pairing token is stored in the current Windows user's Tauri app configuration directory. The extension stores the paired token locally. Rotate it by deleting desktop-pairing.token in the app configuration directory and restarting the companion.

## Safe actions
- Launch only the fixed allowlist: Notepad, Calculator, Chrome, Edge, VS Code.
- Open existing files/folders only inside the approved workspace.
- Read OS and architecture information.

The workspace defaults to %USERPROFILE%\Documents\MiniAlexaWorkspace. Set MINI_ALEXA_WORKSPACE before starting the app to choose a different folder. The companion canonicalizes requested paths and rejects parent traversal and symlinks that resolve outside the workspace.

The browser asks for an explicit confirmation before launch/open actions. The Rust bridge validates the pairing token and repeats the action allowlist/path checks. It never executes arbitrary shell strings or AI-generated executable paths. Close the companion to stop its local bridge.

## Deliberate limits
This first desktop bridge does not modify system volume, registry, Windows dark mode, screenshot capture, arbitrary process termination, or unrestricted file access. It does not submit forms or perform purchases. Those require separate narrowly scoped commands and user confirmations.
