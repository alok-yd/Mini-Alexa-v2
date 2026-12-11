# Mini Alexa Browser Companion (Chrome / Edge)

This is a Manifest V3 extension. It is intentionally separate from the Render web app because a hosted website cannot directly control a user's local browser tabs.

## Install locally

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this `extension/chrome` folder.
4. Open the website tab you want Mini Alexa to read or automate.
5. Open the extension popup and select **Authorize this tab**. Grant permission for that origin only.
6. Return to the Mini Alexa application. The app can now request the supported browser actions against that authorized tab.

For a custom Render domain, update the allowlisted host in `manifest.json`, `content-bridge.js`, and `service-worker.js`, then reload the extension. The default app host is `mini-alexa-v2.onrender.com`; local development on ports 5173 and 8888 is supported.

## Supported actions

- Open an ordinary HTTP(S) URL in a new tab.
- List open tabs (title and URL only).
- Read visible page text and headings from the one authorized site.
- Scroll and find text on that page.
- Switch tabs and close the authorized tab.
- Click one exact visible link or button only after a browser confirmation.
- Fill one visible non-password field only after confirmation. The extension never submits forms.

The extension uses optional host permissions. No website is readable until the user grants that site's origin from the popup. Password/hidden/file fields are never read or filled. Browser settings pages and privileged browser URLs are not supported.

## Limits and privacy

- This extension has no access to passwords or hidden form values.
- The page bridge accepts messages only from the configured Mini Alexa origin.
- Browser page actions are limited to the tab explicitly authorized from the extension popup.
- Click and field-fill actions display an additional confirmation in the target page.
- Form submission, purchases, account-setting changes and financial actions are not automated.
- Page text is returned to the Mini Alexa page so the user can decide what to summarize or share.

## Pair the Windows desktop companion

1. Build and launch the optional Tauri app from `desktop/windows-tauri` (see its README).
2. Copy the 64-character pairing token shown in the desktop app.
3. Open the Mini Alexa extension popup on any tab and paste the token into **Desktop companion pairing**.
4. Select **Pair desktop companion**. The extension validates the token against the local companion and stores it in extension-local storage.
5. Return to Mini Alexa. Requests to launch Notepad, Calculator, Chrome, Edge or VS Code, or open a file/folder inside the configured workspace, display a confirmation first.

The extension requires host access to `http://127.0.0.1:47474/*` for this optional desktop bridge. The desktop companion listens on loopback only and requires the paired bearer token. Never share the token.
