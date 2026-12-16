// Shell side of the desktop app: file access for core's ProjectFs, confined to the project
// folder the user opened. All paths from the webview are relative to that folder; absolute
// paths, `..` and drive prefixes are refused. Writes are atomic (temp file, then rename).
use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    State,
};

#[derive(Default)]
struct ProjectRoot(Mutex<Option<PathBuf>>);

/// A folder outside the project that the user picked to read from (a new source version for
/// the §10 update flow). Read-only: there are no write commands for it.
#[derive(Default)]
struct ExternalRoot(Mutex<Option<PathBuf>>);

fn root_of(slot: &Mutex<Option<PathBuf>>, what: &str) -> Result<PathBuf, String> {
    slot.lock()
        .map_err(|_| format!("{what} state is poisoned"))?
        .clone()
        .ok_or_else(|| format!("no {what} is open"))
}

fn root(state: &ProjectRoot) -> Result<PathBuf, String> {
    root_of(&state.0, "project")
}

fn join_safe(base: PathBuf, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    let safe = rel_path
        .components()
        .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if !safe {
        return Err(format!("path outside the folder: {rel}"));
    }
    Ok(base.join(rel_path))
}

fn resolve(state: &ProjectRoot, rel: &str) -> Result<PathBuf, String> {
    join_safe(root(state)?, rel)
}

/// Windows canonical paths start with `\\?\`; strip it for display.
fn display(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

/// A folder for a new project: created if missing, and refused unless it is empty, so that
/// "New project" never writes into a folder that already holds files.
fn prepare_new_project(path: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(path).map_err(|e| format!("{path}: {e}"))?;
    let dir = fs::canonicalize(path).map_err(|e| format!("{path}: {e}"))?;
    let mut entries = fs::read_dir(&dir).map_err(|e| format!("{}: {e}", display(&dir)))?;
    if entries.next().is_some() {
        return Err(format!("{}: the folder is not empty", display(&dir)));
    }
    Ok(dir)
}

#[tauri::command]
fn create_project(path: String, state: State<'_, ProjectRoot>) -> Result<String, String> {
    let dir = prepare_new_project(&path)?;
    *state.0.lock().map_err(|_| "project state is poisoned")? = Some(dir.clone());
    Ok(display(&dir))
}

#[tauri::command]
fn open_project(path: String, state: State<'_, ProjectRoot>) -> Result<String, String> {
    let dir = fs::canonicalize(&path).map_err(|e| format!("{path}: {e}"))?;
    if !dir.join("project.yaml").is_file() {
        return Err(format!("{}: no project.yaml in this folder", display(&dir)));
    }
    *state.0.lock().map_err(|_| "project state is poisoned")? = Some(dir.clone());
    Ok(display(&dir))
}

fn walk(base: &Path, dir: &Path, out: &mut Vec<String>) -> std::io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?; // does not follow symlinks
        let path = entry.path();
        if kind.is_dir() {
            walk(base, &path, out)?;
        } else if kind.is_file() {
            if let Ok(rel) = path.strip_prefix(base) {
                let parts: Vec<String> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().to_string())
                    .collect();
                out.push(parts.join("/"));
            }
        }
    }
    Ok(())
}

fn list_in(base: PathBuf, dir: &str) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    if base.is_dir() {
        walk(&base, &base, &mut out).map_err(|e| format!("{dir}: {e}"))?;
    }
    out.sort();
    Ok(out)
}

#[tauri::command]
fn list_files(dir: String, state: State<'_, ProjectRoot>) -> Result<Vec<String>, String> {
    list_in(resolve(&state, &dir)?, &dir)
}

#[tauri::command]
fn read_file(path: String, state: State<'_, ProjectRoot>) -> Result<Response, String> {
    let full = resolve(&state, &path)?;
    fs::read(&full)
        .map(Response::new)
        .map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn remove_file(path: String, state: State<'_, ProjectRoot>) -> Result<(), String> {
    let full = resolve(&state, &path)?;
    match fs::remove_file(&full) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("{path}: {e}")),
    }
}

/// Opens a folder outside the project for reading. It must not be inside the project.
#[tauri::command]
fn open_external(
    path: String,
    project: State<'_, ProjectRoot>,
    state: State<'_, ExternalRoot>,
) -> Result<String, String> {
    let dir = fs::canonicalize(&path).map_err(|e| format!("{path}: {e}"))?;
    if !dir.is_dir() {
        return Err(format!("{}: not a folder", display(&dir)));
    }
    if let Ok(p) = root(&project) {
        if dir.starts_with(&p) {
            return Err(format!("{}: pick a folder outside the project", display(&dir)));
        }
    }
    *state.0.lock().map_err(|_| "external state is poisoned")? = Some(dir.clone());
    Ok(display(&dir))
}

#[tauri::command]
fn list_external(dir: String, state: State<'_, ExternalRoot>) -> Result<Vec<String>, String> {
    list_in(join_safe(root_of(&state.0, "external folder")?, &dir)?, &dir)
}

#[tauri::command]
fn read_external(path: String, state: State<'_, ExternalRoot>) -> Result<Response, String> {
    let full = join_safe(root_of(&state.0, "external folder")?, &path)?;
    fs::read(&full)
        .map(Response::new)
        .map_err(|e| format!("{path}: {e}"))
}

fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

/// Raw body = file bytes; header `x-path` = the URI-encoded relative path.
#[tauri::command]
fn write_file(request: Request<'_>, state: State<'_, ProjectRoot>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or("write_file needs an x-path header")?;
    let path = percent_decode(encoded)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("write_file needs a raw byte body".into());
    };
    let full = resolve(&state, &path)?;
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("{path}: {e}"))?;
    }
    let file_name = full
        .file_name()
        .ok_or_else(|| format!("{path}: not a file path"))?
        .to_string_lossy()
        .to_string();
    let tmp = full.with_file_name(format!("{file_name}.tmp-{}", std::process::id()));
    fs::write(&tmp, bytes).map_err(|e| format!("{path}: {e}"))?;
    fs::rename(&tmp, &full).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("{path}: {e}")
    })
}


// ---------------------------------------------------------------- DeepL (§7)
//
// The only network access of the app. DeepL blocks browser calls (CORS), so core's DeepL module
// sends its requests through this command. The key is read here and never reaches the webview:
// from the DEEPL_API_KEY environment variable, else from `.env` in the project folder (which must
// be git-ignored). Only the paths M5 needs are allowed, with GET, and POST for translate.

fn key_from_env_file(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    text.lines().find_map(|line| {
        let value = line.trim().strip_prefix("DEEPL_API_KEY=")?.trim();
        let value = value.trim_matches(|c| c == '"' || c == '\'');
        (!value.is_empty()).then(|| value.to_string())
    })
}

// The key saved from Settings lives in the system keychain (Windows Credential Manager, macOS
// Keychain, Secret Service on Linux), never in a project file, so it cannot be committed.
const KEYRING_SERVICE: &str = "io.github.mshdevtech.translationworkbench";
const KEYRING_USER: &str = "deepl-api-key";

fn keychain_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| format!("keychain: {e}"))
}

fn key_from_keychain() -> Option<String> {
    keychain_entry().ok()?.get_password().ok().filter(|k| !k.trim().is_empty())
}

/// Where the key comes from, in this order: the environment, the keychain (Settings), the
/// project's .env file.
fn find_deepl_key(state: &ProjectRoot) -> Option<(&'static str, String)> {
    if let Ok(k) = std::env::var("DEEPL_API_KEY") {
        if !k.trim().is_empty() {
            return Some(("env", k.trim().to_string()));
        }
    }
    if let Some(k) = key_from_keychain() {
        return Some(("keychain", k.trim().to_string()));
    }
    let dir = root(state).ok()?;
    key_from_env_file(&dir.join(".env")).map(|k| ("project", k))
}

fn deepl_key(state: &ProjectRoot) -> Result<String, String> {
    find_deepl_key(state)
        .map(|(_, k)| k)
        .ok_or_else(|| "no DeepL key: add it in Settings, or set DEEPL_API_KEY".into())
}

/// The last characters of a key, enough to recognise it, never the key itself.
fn key_hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

#[derive(serde::Serialize)]
struct DeeplKeyStatus {
    /// env, keychain, project or none
    source: &'static str,
    hint: Option<String>,
}

#[tauri::command]
fn deepl_key_status(state: State<'_, ProjectRoot>) -> DeeplKeyStatus {
    match find_deepl_key(&state) {
        Some((source, key)) => DeeplKeyStatus { source, hint: Some(key_hint(&key)) },
        None => DeeplKeyStatus { source: "none", hint: None },
    }
}

#[tauri::command]
fn deepl_key_save(key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.chars().any(char::is_whitespace) {
        return Err("the DeepL key must be one word without spaces".into());
    }
    keychain_entry()?.set_password(key).map_err(|e| format!("keychain: {e}"))
}

#[tauri::command]
fn deepl_key_clear() -> Result<(), String> {
    match keychain_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("keychain: {e}")),
    }
}

fn is_lang(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c == '-')
}

/// The same paths as core's DEEPL_PATHS.
fn deepl_path_allowed(method: &str, path: &str) -> bool {
    match (method, path) {
        ("POST", "/v2/translate") => true,
        ("GET", "/v2/usage") | ("GET", "/v3/glossaries") => true,
        ("GET", "/v2/languages?type=source") | ("GET", "/v2/languages?type=target") => true,
        ("GET", p) => {
            let Some(rest) = p.strip_prefix("/v3/glossaries/") else { return false };
            let Some((id, query)) = rest.split_once("/entries?") else { return false };
            if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
                return false;
            }
            let Some((s, t)) = query.split_once('&') else { return false };
            matches!((s.strip_prefix("source_lang="), t.strip_prefix("target_lang=")), (Some(a), Some(b)) if is_lang(a) && is_lang(b))
        }
        _ => false,
    }
}

#[derive(serde::Serialize)]
struct DeeplResponse {
    status: u16,
    body: String,
}

static HTTP: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

#[tauri::command]
async fn deepl_request(
    method: String,
    path: String,
    body: Option<String>,
    state: State<'_, ProjectRoot>,
) -> Result<DeeplResponse, String> {
    if !deepl_path_allowed(&method, &path) {
        return Err(format!("DeepL path not allowed: {method} {path}"));
    }
    let key = deepl_key(&state)?;
    let host = if key.ends_with(":fx") { "https://api-free.deepl.com" } else { "https://api.deepl.com" };
    let client = HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("HTTP client")
    });
    let url = format!("{host}{path}");
    let req = if method == "POST" { client.post(&url) } else { client.get(&url) };
    let mut req = req.header("Authorization", format!("DeepL-Auth-Key {key}"));
    if let Some(b) = body {
        req = req.header("Content-Type", "application/json").body(b);
    }
    let res = req.send().await.map_err(|e| format!("DeepL request failed: {e}"))?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| format!("DeepL response unreadable: {e}"))?;
    Ok(DeeplResponse { status, body })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state_at(dir: &Path) -> ProjectRoot {
        ProjectRoot(Mutex::new(Some(dir.to_path_buf())))
    }

    #[test]
    fn resolve_stays_inside_the_project() {
        let s = state_at(Path::new("/project"));
        assert!(resolve(&s, "work/uk/text/db/a.work.tsv").is_ok());
        assert!(resolve(&s, "").is_ok());
        assert!(resolve(&s, "../outside.txt").is_err());
        assert!(resolve(&s, "work/../../outside.txt").is_err());
        assert!(resolve(&s, "/etc/passwd").is_err());
        #[cfg(windows)]
        {
            assert!(resolve(&s, "C:\\Windows\\win.ini").is_err());
            assert!(resolve(&s, "C:relative.txt").is_err());
            assert!(resolve(&s, "\\\\server\\share\\x").is_err());
        }
    }

    #[test]
    fn resolve_needs_an_open_project() {
        assert!(resolve(&ProjectRoot::default(), "a.txt").is_err());
        assert!(root_of(&ExternalRoot::default().0, "external folder").is_err());
    }

    #[test]
    fn external_paths_are_confined_too() {
        assert!(join_safe(PathBuf::from("/new-source"), "text/db/a.loc.tsv").is_ok());
        assert!(join_safe(PathBuf::from("/new-source"), "../project/work/x").is_err());
    }

    #[test]
    fn percent_decode_matches_encode_uri_component() {
        assert_eq!(percent_decode("work%2Fuk%2Ftext%2Fdb%2Fa.work.tsv").unwrap(), "work/uk/text/db/a.work.tsv");
        assert_eq!(percent_decode("%D1%84%D0%B0%D0%B9%D0%BB").unwrap(), "файл");
        assert_eq!(percent_decode("plain").unwrap(), "plain");
        assert!(percent_decode("%zz").is_err());
    }

    #[test]
    fn walk_lists_files_with_forward_slashes() {
        let dir = std::env::temp_dir().join(format!("tw-walk-{}", std::process::id()));
        fs::create_dir_all(dir.join("a/b")).unwrap();
        fs::write(dir.join("a/b/c.txt"), b"x").unwrap();
        fs::write(dir.join("top.txt"), b"y").unwrap();
        let mut out = Vec::new();
        walk(&dir, &dir, &mut out).unwrap();
        out.sort();
        assert_eq!(out, vec!["a/b/c.txt".to_string(), "top.txt".to_string()]);
        fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn new_project_folder_must_be_new_or_empty() {
        let base = std::env::temp_dir().join(format!("tw-new-{}", std::process::id()));
        let fresh = base.join("a/b");
        assert!(prepare_new_project(fresh.to_str().unwrap()).is_ok());
        fs::write(fresh.join("x.txt"), "x").unwrap();
        assert!(prepare_new_project(fresh.to_str().unwrap()).unwrap_err().contains("not empty"));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn deepl_allows_only_the_m5_paths() {
        assert!(deepl_path_allowed("POST", "/v2/translate"));
        assert!(deepl_path_allowed("GET", "/v2/usage"));
        assert!(deepl_path_allowed("GET", "/v3/glossaries"));
        assert!(deepl_path_allowed("GET", "/v2/languages?type=target"));
        assert!(!deepl_path_allowed("GET", "/v2/languages?type=all"));
        assert!(deepl_path_allowed("GET", "/v3/glossaries/abc-123/entries?source_lang=ru&target_lang=uk"));
        assert!(!deepl_path_allowed("GET", "/v2/translate"));
        assert!(!deepl_path_allowed("POST", "/v2/usage"));
        assert!(!deepl_path_allowed("DELETE", "/v3/glossaries/abc"));
        assert!(!deepl_path_allowed("GET", "/v3/glossaries/abc"));
        assert!(!deepl_path_allowed("GET", "/v3/glossaries/a/entries?source_lang=ru&target_lang=uk&x=1"));
        assert!(!deepl_path_allowed("GET", "/v3/glossaries/../entries?source_lang=ru&target_lang=uk"));
    }

    #[test]
    fn deepl_key_is_read_from_env_file() {
        let dir = std::env::temp_dir().join(format!("tw-key-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(".env"), "OTHER=1\nDEEPL_API_KEY=\"abc:fx\"\n").unwrap();
        assert_eq!(key_from_env_file(&dir.join(".env")).as_deref(), Some("abc:fx"));
        assert_eq!(key_from_env_file(&dir.join("missing")), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    /// Writes, reads and deletes a throwaway entry in the real system keychain.
    /// Run by hand: cargo test -- --ignored keychain_round_trip
    #[test]
    #[ignore]
    fn keychain_round_trip() {
        let e = keyring::Entry::new(KEYRING_SERVICE, "selftest").unwrap();
        e.set_password("abc:fx").unwrap();
        assert_eq!(e.get_password().unwrap(), "abc:fx");
        e.delete_credential().unwrap();
        assert!(matches!(e.get_password(), Err(keyring::Error::NoEntry)));
    }

    #[test]
    fn key_hint_shows_only_the_end() {
        assert_eq!(key_hint("abcdef-123:fx"), "3:fx");
        assert_eq!(key_hint("ab"), "ab");
    }

}


/// The repository whose GitHub Releases carry the app and its update manifest (M8 item 1).
const RELEASES_API: &str = "https://api.github.com/repos/mshdevtech/translation-workbench/releases/latest";
const RELEASES_PAGE: &str = "https://github.com/mshdevtech/translation-workbench/releases/";

#[derive(serde::Serialize)]
struct LatestRelease {
    version: String,
    url: String,
}

/// The newest published release, for the fallback when the signed updater cannot be used:
/// the app then only says a new version exists and opens its release page.
#[tauri::command]
async fn latest_release() -> Result<LatestRelease, String> {
    let client = HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("HTTP client")
    });
    let res = client
        .get(RELEASES_API)
        .header("User-Agent", "translation-workbench")
        .header("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("release check failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("release check failed: HTTP {}", res.status().as_u16()));
    }
    let text = res.text().await.map_err(|e| format!("release check unreadable: {e}"))?;
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("release check unreadable: {e}"))?;
    let version = v["tag_name"].as_str().unwrap_or_default().to_string();
    let url = v["html_url"].as_str().unwrap_or_default().to_string();
    if version.is_empty() || !url.starts_with(RELEASES_PAGE) {
        return Err("release check: unexpected answer".into());
    }
    Ok(LatestRelease { version, url })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Size, position and maximized state are remembered between runs (M8 item 15).
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // Updates (M8 item 1): signed with a free minisign key; see the README.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ProjectRoot::default())
        .manage(ExternalRoot::default())
        .invoke_handler(tauri::generate_handler![
            open_project,
            create_project,
            deepl_request,
            deepl_key_status,
            deepl_key_save,
            deepl_key_clear,
            list_files,
            read_file,
            write_file,
            remove_file,
            open_external,
            list_external,
            read_external,
            latest_release
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
