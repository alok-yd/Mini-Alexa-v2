const tokenElement = document.getElementById('token');
const bridgeElement = document.getElementById('bridge');
const workspaceElement = document.getElementById('workspace');
let pairingToken = '';

async function loadPairingInfo() {
  try {
    const details = await window.__TAURI__.core.invoke('get_pairing_info');
    pairingToken = details.token;
    tokenElement.textContent = pairingToken;
    bridgeElement.textContent = 'Local bridge: ' + details.address;
    workspaceElement.textContent = details.workspace_root;
  } catch {
    tokenElement.textContent = 'Could not read pairing details. Restart the desktop companion.';
    bridgeElement.textContent = '';
  }
}

document.getElementById('copy').addEventListener('click', async () => {
  if (!pairingToken) return;
  try {
    await navigator.clipboard.writeText(pairingToken);
    document.getElementById('copy').textContent = 'Copied';
  } catch {
    document.getElementById('copy').textContent = 'Select and copy the token above';
  }
});

void loadPairingInfo();
