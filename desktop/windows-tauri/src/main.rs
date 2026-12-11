#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
    process::Command,
    thread,
};
use tauri::{Manager, State};
use tiny_http::{Header, Method, Response, Server};
use uuid::Uuid;

const BRIDGE_ADDRESS: &str = "127.0.0.1:47474";
const MAX_REQUEST_BYTES: u64 = 8 * 1024;

#[derive(Clone)]
struct BridgeState {
    token: String,
    workspace_root: PathBuf,
}

#[derive(Serialize)]
struct PairingInfo {
    token: String,
    address: String,
    workspace_root: String,
}

#[tauri::command]
fn get_pairing_info(state: State<'_, BridgeState>) -> PairingInfo {
    PairingInfo {
        token: state.token.clone(),
        address: format!("http://{BRIDGE_ADDRESS}/v1/action"),
        workspace_root: state.workspace_root.display().to_string(),
    }
}

fn load_or_create_token(config_dir: &Path) -> Result<String, String> {
    fs::create_dir_all(config_dir).map_err(|error| format!("Cannot create app config directory: {error}"))?;
    let token_file = config_dir.join("desktop-pairing.token");
    if let Ok(existing) = fs::read_to_string(&token_file) {
        let token = existing.trim();
        if token.len() >= 64 && token.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Ok(token.to_string());
        }
    }
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    fs::write(&token_file, &token).map_err(|error| format!("Cannot store pairing token: {error}"))?;
    Ok(token)
}

fn workspace_root() -> Result<PathBuf, String> {
    let configured = std::env::var("MINI_ALEXA_WORKSPACE").ok();
    let path = if let Some(path) = configured {
        PathBuf::from(path)
    } else {
        let profile = std::env::var("USERPROFILE")
            .map_err(|_| "USERPROFILE is not available. Set MINI_ALEXA_WORKSPACE.".to_string())?;
        PathBuf::from(profile).join("Documents").join("MiniAlexaWorkspace")
    };
    fs::create_dir_all(&path).map_err(|error| format!("Cannot create workspace folder: {error}"))?;
    fs::canonicalize(path).map_err(|error| format!("Cannot resolve workspace folder: {error}"))
}

fn response(status: u16, payload: Value) -> Response<std::io::Cursor<Vec<u8>>> {
    let body = serde_json::to_vec(&payload).unwrap_or_else(|_| b"{\"success\":false}".to_vec());
    let mut response = Response::from_data(body).with_status_code(status);
    for (name, value) in [
        ("Content-Type", "application/json; charset=utf-8"),
        ("Cache-Control", "no-store"),
        ("Access-Control-Allow-Origin", "*"),
        ("Access-Control-Allow-Headers", "Authorization, Content-Type"),
        ("Access-Control-Allow-Methods", "POST, OPTIONS"),
    ] {
        if let Ok(header) = Header::from_bytes(name.as_bytes(), value.as_bytes()) {
            response.add_header(header);
        }
    }
    response
}

fn authorized(request: &tiny_http::Request, token: &str) -> bool {
    let supplied = request
        .headers()
        .iter()
        .find(|header| header.field.equiv("Authorization"))
        .map(|header| header.value.as_str())
        .unwrap_or_default();
    let expected = format!("Bearer {token}");
    if supplied.len() != expected.len() {
        return false;
    }
    supplied
        .bytes()
        .zip(expected.bytes())
        .fold(0u8, |difference, (left, right)| difference | (left ^ right))
        == 0
}

fn safe_workspace_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if relative.trim().is_empty() || relative.len() > 512 {
        return Err("Provide a relative path inside the configured workspace.".into());
    }
    let requested = Path::new(relative);
    if requested.is_absolute()
        || requested.components().any(|part| matches!(part, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return Err("Absolute paths and parent-directory traversal are not allowed.".into());
    }
    let canonical = fs::canonicalize(root.join(requested))
        .map_err(|_| "The requested workspace file or folder does not exist.".to_string())?;
    if !canonical.starts_with(root) {
        return Err("The requested path resolves outside the approved workspace.".into());
    }
    Ok(canonical)
}

fn open_allowlisted_app(app_name: &str) -> Result<Value, String> {
    let executable = match app_name {
        "notepad" => "notepad.exe",
        "calculator" => "calc.exe",
        "chrome" => "chrome.exe",
        "edge" => "msedge.exe",
        "vscode" => "code.exe",
        _ => return Err("Application is not on the Mini Alexa desktop allowlist.".into()),
    };
    #[cfg(target_os = "windows")]
    {
        Command::new(executable)
            .spawn()
            .map_err(|error| format!("Could not launch {app_name}: {error}"))?;
        Ok(json!({ "success": true, "message": format!("Launched {app_name}.") }))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = executable;
        Err("The desktop companion currently supports Windows only.".into())
    }
}

fn execute_desktop_action(state: &BridgeState, payload: &Value) -> Result<Value, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or_default();
    let args = payload.get("args").unwrap_or(&Value::Null);
    match action {
        "desktop_get_system_info" => Ok(json!({
            "success": true,
            "os": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "workspaceRoot": state.workspace_root.display().to_string()
        })),
        "desktop_open_app" => {
            let app = args.get("app").and_then(Value::as_str).unwrap_or_default();
            open_allowlisted_app(app)
        }
        "desktop_open_workspace_path" => {
            let relative = args.get("path").and_then(Value::as_str).unwrap_or_default();
            let path = safe_workspace_path(&state.workspace_root, relative)?;
            #[cfg(target_os = "windows")]
            {
                Command::new("explorer.exe")
                    .arg(&path)
                    .spawn()
                    .map_err(|error| format!("Could not open the workspace path: {error}"))?;
                Ok(json!({ "success": true, "message": "Opened the requested item inside the approved workspace." }))
            }
            #[cfg(not(target_os = "windows"))]
            {
                let _ = path;
                Err("The desktop companion currently supports Windows only.".into())
            }
        }
        _ => Err("Desktop action is not supported.".into()),
    }
}

fn handle_request(mut request: tiny_http::Request, state: &BridgeState) {
    if request.method() == &Method::Options {
        let _ = request.respond(response(204, json!({})));
        return;
    }
    if request.method() != &Method::Post || request.url() != "/v1/action" {
        let _ = request.respond(response(404, json!({ "success": false, "message": "Not found." })));
        return;
    }
    if !authorized(&request, &state.token) {
        let _ = request.respond(response(401, json!({ "success": false, "message": "Desktop companion pairing token is invalid." })));
        return;
    }

    let mut body = String::new();
    let read_result = request.as_reader().take(MAX_REQUEST_BYTES).read_to_string(&mut body);
    if read_result.is_err() || body.len() as u64 >= MAX_REQUEST_BYTES {
        let _ = request.respond(response(413, json!({ "success": false, "message": "Request body is invalid or too large." })));
        return;
    }
    let parsed: Value = match serde_json::from_str(&body) {
        Ok(value) => value,
        Err(_) => {
            let _ = request.respond(response(400, json!({ "success": false, "message": "Request body must be valid JSON." })));
            return;
        }
    };
    let result = match execute_desktop_action(state, &parsed) {
        Ok(value) => (200, value),
        Err(message) => (400, json!({ "success": false, "message": message })),
    };
    let _ = request.respond(response(result.0, result.1));
}

fn run_local_bridge(state: BridgeState) {
    let server = match Server::http(BRIDGE_ADDRESS) {
        Ok(server) => server,
        Err(error) => {
            eprintln!("Mini Alexa local desktop bridge could not bind to {BRIDGE_ADDRESS}: {error}");
            return;
        }
    };
    println!("Mini Alexa local desktop bridge listening on {BRIDGE_ADDRESS}");
    for request in server.incoming_requests() {
        handle_request(request, &state);
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let token = load_or_create_token(&config_dir).map_err(std::io::Error::other)?;
            let root = workspace_root().map_err(std::io::Error::other)?;
            let state = BridgeState { token, workspace_root: root };
            app.manage(state.clone());
            thread::Builder::new()
                .name("mini-alexa-local-bridge".into())
                .spawn(move || run_local_bridge(state))?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_pairing_info])
        .run(tauri::generate_context!())
        .expect("error while running Mini Alexa Desktop Companion");
}
