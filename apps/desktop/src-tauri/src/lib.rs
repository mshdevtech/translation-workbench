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

// ---------------------------------------------------------------- packs (M9)
//
// Read access to installed game and mod packs, by the places project.yaml stores: `workshop:<item
// id>/<name>.pack`, `data:<game folder>/<name>.pack` and `file:<path>.pack`. Only `.pack` files can
// be read, in ranges (a pack may hold gigabytes). The one command that writes is `install_mod`: it
// puts a pack built by the project into a game's data folder and never replaces the game's own packs.

fn steam_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("TW_STEAM_DIR") {
        return Some(PathBuf::from(dir));
    }
    #[cfg(windows)]
    {
        let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey(r"Software\Valve\Steam").ok()?;
        key.get_value::<String, _>("SteamPath").ok().map(PathBuf::from)
    }
    #[cfg(not(windows))]
    {
        let home = PathBuf::from(std::env::var_os("HOME")?);
        [".local/share/Steam", ".steam/steam", "Library/Application Support/Steam"]
            .iter()
            .map(|p| home.join(p))
            .find(|p| p.is_dir())
    }
}

/// Every value of a key in Valve's text format, such as `"path"  "D:\\Games"`.
fn vdf_values(text: &str, key: &str) -> Vec<String> {
    let quoted = format!("\"{key}\"");
    text.lines()
        .filter_map(|l| l.trim().strip_prefix(quoted.as_str())?.trim().strip_prefix('"')?.strip_suffix('"'))
        .map(|v| v.replace("\\\\", "\\"))
        .collect()
}

/// The library folders named in Steam's libraryfolders.vdf.
fn library_paths(vdf: &str) -> Vec<PathBuf> {
    vdf_values(vdf, "path").into_iter().map(PathBuf::from).collect()
}

fn steam_libraries() -> Vec<PathBuf> {
    let Some(steam) = steam_dir() else { return Vec::new() };
    let vdf = fs::read_to_string(steam.join("steamapps/libraryfolders.vdf")).unwrap_or_default();
    let mut all = vec![steam];
    all.extend(library_paths(&vdf));
    all
}

fn find_pack(place: &str, libraries: &[PathBuf]) -> Result<PathBuf, String> {
    let missing = || format!("pack not found: {place}");
    if !place.to_lowercase().ends_with(".pack") {
        return Err(format!("not a pack: {place}"));
    }
    if let Some(path) = place.strip_prefix("file:") {
        let p = PathBuf::from(path);
        return if p.is_absolute() && p.is_file() { Ok(p) } else { Err(missing()) };
    }
    let (kind, rest) = place.split_once(':').ok_or_else(missing)?;
    let (folder, name) = rest.split_once('/').ok_or_else(missing)?;
    for lib in libraries {
        let apps = lib.join("steamapps");
        let roots: Vec<PathBuf> = match kind {
            "data" => vec![join_safe(apps.join("common"), folder)?.join("data")],
            "workshop" => fs::read_dir(apps.join("workshop/content"))
                .into_iter()
                .flatten()
                .flatten()
                .map(|game| join_safe(game.path(), folder))
                .collect::<Result<_, _>>()?,
            _ => return Err(missing()),
        };
        for root in roots {
            let p = join_safe(root, name)?;
            if p.is_file() {
                return Ok(p);
            }
        }
    }
    Err(missing())
}

#[tauri::command(async)]
fn pack_size(place: String) -> Result<u64, String> {
    let path = find_pack(&place, &steam_libraries())?;
    fs::metadata(&path).map(|m| m.len()).map_err(|e| format!("{place}: {e}"))
}

fn files_in(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect()
}

fn is_pack(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pack"))
}

/// The Steam manifests of the installed games that keep their files in packs.
fn games_with_packs(libraries: &[PathBuf]) -> Vec<String> {
    let mut out = Vec::new();
    for lib in libraries {
        let apps = lib.join("steamapps");
        for file in files_in(&apps) {
            let name = file.file_name().unwrap_or_default().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = fs::read_to_string(&file) else { continue };
            let Some(folder) = vdf_values(&text, "installdir").into_iter().next() else { continue };
            let Ok(dir) = join_safe(apps.join("common"), &folder) else { continue };
            if !out.contains(&text) && files_in(&dir.join("data")).iter().any(|p| is_pack(p)) {
                out.push(text);
            }
        }
    }
    out
}

#[derive(serde::Serialize)]
struct InstalledPack {
    place: String,
    size: u64,
    modified: u64,
}

#[derive(serde::Serialize)]
struct InstalledPacks {
    /// Steam's appworkshop_<id>.acf: when each item was updated.
    workshop: String,
    /// The game launcher's list of mods with their titles.
    launcher: Vec<String>,
    packs: Vec<InstalledPack>,
}

fn pack_entry(kind: &str, folder: &str, path: &Path) -> Option<InstalledPack> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
    Some(InstalledPack { place: format!("{kind}:{folder}/{}", path.file_name()?.to_string_lossy()), size: meta.len(), modified })
}

/// The packs of one game: those in its data folder and those of its Workshop items.
fn packs_of(libraries: &[PathBuf], app_id: &str, folder: &str) -> Result<InstalledPacks, String> {
    if app_id.is_empty() || !app_id.chars().all(|c| c.is_ascii_digit()) {
        return Err(format!("not a Steam app id: {app_id}"));
    }
    let mut out = InstalledPacks { workshop: String::new(), launcher: Vec::new(), packs: Vec::new() };
    for lib in libraries {
        let apps = lib.join("steamapps");
        if out.workshop.is_empty() {
            out.workshop = fs::read_to_string(apps.join(format!("workshop/appworkshop_{app_id}.acf"))).unwrap_or_default();
        }
        let data = join_safe(apps.join("common"), folder)?.join("data");
        out.packs.extend(files_in(&data).iter().filter(|p| is_pack(p)).filter_map(|p| pack_entry("data", folder, p)));
        for item in fs::read_dir(apps.join("workshop/content").join(app_id)).into_iter().flatten().flatten() {
            let id = item.file_name().to_string_lossy().to_string();
            out.packs.extend(files_in(&item.path()).iter().filter(|p| is_pack(p)).filter_map(|p| pack_entry("workshop", &id, p)));
        }
    }
    // The main library is also named in libraryfolders.vdf, so it is seen twice.
    out.packs.sort_by(|a, b| a.place.cmp(&b.place));
    out.packs.dedup_by(|a, b| a.place == b.place);
    Ok(out)
}

#[tauri::command(async)]
fn steam_games() -> Vec<String> {
    games_with_packs(&steam_libraries())
}

#[tauri::command(async)]
fn steam_packs(app_id: String, folder: String) -> Result<InstalledPacks, String> {
    let mut out = packs_of(&steam_libraries(), &app_id, &folder)?;
    if let Some(data) = std::env::var_os("APPDATA") {
        out.launcher = files_in(&PathBuf::from(data).join("The Creative Assembly/Launcher"))
            .iter()
            .filter(|p| p.to_string_lossy().ends_with("-moddata.dat"))
            .filter_map(|p| fs::read_to_string(p).ok())
            .collect();
    }
    Ok(out)
}

fn read_range(path: &Path, offset: u64, length: u64) -> std::io::Result<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = fs::File::open(path)?;
    f.seek(SeekFrom::Start(offset))?;
    let mut out = Vec::new();
    f.take(length).read_to_end(&mut out)?;
    Ok(out)
}

#[tauri::command(async)]
fn pack_read(place: String, offset: u64, length: u64) -> Result<Response, String> {
    let path = find_pack(&place, &steam_libraries())?;
    read_range(&path, offset, length).map(Response::new).map_err(|e| format!("{place}: {e}"))
}

#[derive(serde::Serialize, Debug)]
struct Installed {
    path: String,
    size: u64,
    modified: u64,
    /// The file that was there before and did not come from this project, kept under a new name.
    backup: Option<String>,
}

/// Size and time of the pack this project installed last.
type Known = Option<(u64, u64)>;

fn stamp(path: &Path) -> std::io::Result<(u64, u64)> {
    let meta = fs::metadata(path)?;
    let secs = meta.modified()?.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    Ok((meta.len(), secs))
}

/// Copies a built pack into a data folder. The copy is written beside the target and renamed, so a
/// failure leaves the old file whole.
fn install_pack(from: &Path, data: &Path, name: &str, known: Known) -> Result<Installed, String> {
    let simple = Path::new(name).components().count() == 1 && !name.contains(['/', '\\', ':']);
    if !simple || !is_pack(Path::new(name)) {
        return Err(format!("not a pack name: {name}"));
    }
    // The game lists its own files in manifest.txt; without the list nothing can be told apart.
    let manifest = fs::read(data.join("manifest.txt")).map_err(|e| format!("manifest.txt of the game: {e}"))?;
    let manifest = String::from_utf8_lossy(&manifest).to_lowercase();
    if manifest.lines().any(|l| l.split('\t').next().map(str::trim) == Some(name.to_lowercase().as_str())) {
        return Err(format!("{name} is part of the game"));
    }
    let explain = |e: std::io::Error| match e.raw_os_error() {
        // Access denied, sharing violation, lock violation: the game or its launcher holds the file.
        Some(5 | 32 | 33) if cfg!(windows) => format!("{name} is in use: {e}"),
        _ => format!("{name}: {e}"),
    };
    let target = data.join(name);
    let tmp = data.join(format!("{name}.tmp-{}", std::process::id()));
    let copied = fs::copy(from, &tmp).and_then(|_| {
        // `fs::copy` keeps the time of the original on some systems: the time of the copy is what is remembered.
        fs::OpenOptions::new().write(true).open(&tmp)?.set_modified(std::time::SystemTime::now())
    });
    if let Err(e) = copied {
        let _ = fs::remove_file(&tmp);
        return Err(explain(e));
    }
    let mut backup = None;
    if target.exists() && stamp(&target).ok() != known {
        let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        // Not `.pack`, so the game does not load it.
        let old = data.join(format!("{name}.backup-{secs}"));
        if let Err(e) = fs::rename(&target, &old) {
            let _ = fs::remove_file(&tmp);
            return Err(explain(e));
        }
        backup = Some(old);
    }
    if let Err(e) = fs::rename(&tmp, &target) {
        if let Some(old) = &backup {
            let _ = fs::rename(old, &target);
        }
        let _ = fs::remove_file(&tmp);
        return Err(explain(e));
    }
    let (size, modified) = stamp(&target).map_err(explain)?;
    Ok(Installed { path: display(&target), size, modified, backup: backup.map(|p| display(&p)) })
}

/// Installs `export/<name>.pack` of the project at `data:<game folder>/<name>.pack`.
#[tauri::command(async)]
fn install_mod(from: String, place: String, known: Known, state: State<'_, ProjectRoot>) -> Result<Installed, String> {
    let source = resolve(&state, &from)?;
    if !from.starts_with("export/") || !is_pack(&source) || !source.is_file() {
        return Err(format!("not a built mod: {from}"));
    }
    let (folder, name) = place.strip_prefix("data:").and_then(|p| p.split_once('/')).ok_or_else(|| format!("not a data folder: {place}"))?;
    for lib in steam_libraries() {
        let data = join_safe(lib.join("steamapps/common"), folder)?.join("data");
        if data.is_dir() {
            return install_pack(&source, &data, name, known);
        }
    }
    Err(format!("game folder not found: {folder}"))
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
// DeepL, Gemini (below) and the update check are the only network access of the app. DeepL blocks
// browser calls (CORS), so core's DeepL module sends its requests through this command. The key is
// read here and never reaches the webview: from the DEEPL_API_KEY environment variable, the system
// keychain, else from `.env` in the project folder (which must be git-ignored). Only the paths M5
// needs are allowed, with GET, and POST for translate.

/// Where the key of a service is looked for.
struct KeyPlace {
    name: &'static str,
    env: &'static str,
    keychain: &'static str,
}
const DEEPL: KeyPlace = KeyPlace { name: "DeepL", env: "DEEPL_API_KEY", keychain: "deepl-api-key" };
const GEMINI: KeyPlace = KeyPlace { name: "Gemini", env: "GEMINI_API_KEY", keychain: "gemini-api-key" };

fn key_from_env_file(path: &Path, name: &str) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    text.lines().find_map(|line| {
        let value = line.trim().strip_prefix(name)?.strip_prefix('=')?.trim();
        let value = value.trim_matches(|c| c == '"' || c == '\'');
        (!value.is_empty()).then(|| value.to_string())
    })
}

// The key saved from Settings lives in the system keychain (Windows Credential Manager, macOS
// Keychain, Secret Service on Linux), never in a project file, so it cannot be committed.
const KEYRING_SERVICE: &str = "io.github.mshdevtech.translationworkbench";

fn keychain_entry(place: &KeyPlace) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, place.keychain).map_err(|e| format!("keychain: {e}"))
}

fn key_from_keychain(place: &KeyPlace) -> Option<String> {
    keychain_entry(place).ok()?.get_password().ok().filter(|k| !k.trim().is_empty())
}

/// Where the key comes from, in this order: the environment, the keychain (Settings), the
/// project's .env file.
fn find_key(place: &KeyPlace, state: &ProjectRoot) -> Option<(&'static str, String)> {
    if let Ok(k) = std::env::var(place.env) {
        if !k.trim().is_empty() {
            return Some(("env", k.trim().to_string()));
        }
    }
    if let Some(k) = key_from_keychain(place) {
        return Some(("keychain", k.trim().to_string()));
    }
    let dir = root(state).ok()?;
    key_from_env_file(&dir.join(".env"), place.env).map(|k| ("project", k))
}

fn service_key(place: &KeyPlace, state: &ProjectRoot) -> Result<String, String> {
    find_key(place, state)
        .map(|(_, k)| k)
        .ok_or_else(|| format!("no {} key: add it in Settings, or set {}", place.name, place.env))
}

/// The last characters of a key, enough to recognise it, never the key itself.
fn key_hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

#[derive(serde::Serialize)]
struct KeyStatus {
    /// env, keychain, project or none
    source: &'static str,
    hint: Option<String>,
}

fn key_status(place: &KeyPlace, state: &ProjectRoot) -> KeyStatus {
    match find_key(place, state) {
        Some((source, key)) => KeyStatus { source, hint: Some(key_hint(&key)) },
        None => KeyStatus { source: "none", hint: None },
    }
}

fn key_save(place: &KeyPlace, key: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.chars().any(char::is_whitespace) {
        return Err(format!("the {} key must be one word without spaces", place.name));
    }
    keychain_entry(place)?.set_password(key).map_err(|e| format!("keychain: {e}"))
}

fn key_clear(place: &KeyPlace) -> Result<(), String> {
    match keychain_entry(place)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("keychain: {e}")),
    }
}

#[tauri::command]
fn deepl_key_status(state: State<'_, ProjectRoot>) -> KeyStatus {
    key_status(&DEEPL, &state)
}

#[tauri::command]
fn deepl_key_save(key: String) -> Result<(), String> {
    key_save(&DEEPL, &key)
}

#[tauri::command]
fn deepl_key_clear() -> Result<(), String> {
    key_clear(&DEEPL)
}

#[tauri::command]
fn gemini_key_status(state: State<'_, ProjectRoot>) -> KeyStatus {
    key_status(&GEMINI, &state)
}

#[tauri::command]
fn gemini_key_save(key: String) -> Result<(), String> {
    key_save(&GEMINI, &key)
}

#[tauri::command]
fn gemini_key_clear() -> Result<(), String> {
    key_clear(&GEMINI)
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
struct ApiResponse {
    status: u16,
    body: String,
}

static HTTP: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

fn http_client() -> &'static reqwest::Client {
    HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("HTTP client")
    })
}

#[tauri::command]
async fn deepl_request(
    method: String,
    path: String,
    body: Option<String>,
    state: State<'_, ProjectRoot>,
) -> Result<ApiResponse, String> {
    if !deepl_path_allowed(&method, &path) {
        return Err(format!("DeepL path not allowed: {method} {path}"));
    }
    let key = service_key(&DEEPL, &state)?;
    let host = if key.ends_with(":fx") { "https://api-free.deepl.com" } else { "https://api.deepl.com" };
    let client = http_client();
    let url = format!("{host}{path}");
    let req = if method == "POST" { client.post(&url) } else { client.get(&url) };
    let mut req = req.header("Authorization", format!("DeepL-Auth-Key {key}"));
    if let Some(b) = body {
        req = req.header("Content-Type", "application/json").body(b);
    }
    let res = req.send().await.map_err(|e| format!("DeepL request failed: {e}"))?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| format!("DeepL response unreadable: {e}"))?;
    Ok(ApiResponse { status, body })
}

// ---------------------------------------------------------------- Gemini (§8 "Ask AI")
//
// The same rules as for DeepL: the key stays here, and only the two paths of core's GEMINI_PATHS
// are allowed. The key goes in a header, never in the address.

const GEMINI_HOST: &str = "https://generativelanguage.googleapis.com";

/// The same paths as core's GEMINI_PATHS.
fn gemini_path_allowed(method: &str, path: &str) -> bool {
    match method {
        "GET" => path == "/v1beta/models?pageSize=1000",
        "POST" => path
            .strip_prefix("/v1beta/models/")
            .and_then(|p| p.strip_suffix(":generateContent"))
            .is_some_and(|m| !m.is_empty() && m.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')),
        _ => false,
    }
}

#[tauri::command]
async fn gemini_request(
    method: String,
    path: String,
    body: Option<String>,
    state: State<'_, ProjectRoot>,
) -> Result<ApiResponse, String> {
    if !gemini_path_allowed(&method, &path) {
        return Err(format!("Gemini path not allowed: {method} {path}"));
    }
    let key = service_key(&GEMINI, &state)?;
    let url = format!("{GEMINI_HOST}{path}");
    let client = http_client();
    let req = if method == "POST" { client.post(&url) } else { client.get(&url) };
    // A model that thinks first may need more than the usual minute.
    let mut req = req.header("x-goog-api-key", key).timeout(std::time::Duration::from_secs(180));
    if let Some(b) = body {
        req = req.header("Content-Type", "application/json").body(b);
    }
    let res = req.send().await.map_err(|e| format!("Gemini request failed: {e}"))?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| format!("Gemini response unreadable: {e}"))?;
    Ok(ApiResponse { status, body })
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
    fn packs_are_found_by_place_and_read_in_ranges() {
        let base = std::env::temp_dir().join(format!("tw-packs-{}", std::process::id()));
        let item = base.join("steamapps/workshop/content/325610/42");
        let data = base.join("steamapps/common/Some Game/data");
        fs::create_dir_all(&item).unwrap();
        fs::create_dir_all(&data).unwrap();
        fs::write(item.join("mod.pack"), b"0123456789").unwrap();
        fs::write(item.join("secret.txt"), b"x").unwrap();
        fs::write(data.join("local_en.pack"), b"en").unwrap();
        let libs = [PathBuf::from("/no-such-library"), base.clone()];
        let found = find_pack("workshop:42/mod.pack", &libs).unwrap();
        assert_eq!(read_range(&found, 3, 4).unwrap(), b"3456");
        assert_eq!(read_range(&found, 8, 40).unwrap(), b"89");
        assert!(find_pack("data:Some Game/local_en.pack", &libs).is_ok());
        assert!(find_pack(&format!("file:{}", item.join("mod.pack").display()), &libs).is_ok());
        for bad in ["workshop:42/secret.txt", "workshop:42/other.pack", "workshop:../42/mod.pack", "workshop:42/../42/mod.pack", "data:../Some Game/local_en.pack", "file:mod.pack", "other:42/mod.pack", "mod.pack"] {
            assert!(find_pack(bad, &libs).is_err(), "{bad}");
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_built_pack_is_installed_and_other_files_are_kept() {
        let base = std::env::temp_dir().join(format!("tw-install-{}", std::process::id()));
        fs::create_dir_all(&base).unwrap();
        let built = base.join("built.pack");
        fs::write(&built, b"new").unwrap();
        // Without the game's list of its own files nothing is written.
        assert!(install_pack(&built, &base, "mod.pack", None).is_err());
        fs::write(base.join("manifest.txt"), "ui/a.png\t1\nData.pack\t5\n").unwrap();
        for bad in ["data.pack", "../mod.pack", "a/mod.pack", "a\\mod.pack", "C:mod.pack", "mod.txt", ""] {
            assert!(install_pack(&built, &base, bad, None).is_err(), "{bad}");
        }
        let first = install_pack(&built, &base, "mod.pack", None).unwrap();
        assert_eq!((first.size, first.backup.is_none()), (3, true));
        // Its own copy is replaced; anything else is kept.
        fs::write(&built, b"newer").unwrap();
        let second = install_pack(&built, &base, "mod.pack", Some((first.size, first.modified))).unwrap();
        assert!(second.backup.is_none());
        fs::write(base.join("mod.pack"), b"by someone else").unwrap();
        let third = install_pack(&built, &base, "mod.pack", Some((second.size, second.modified))).unwrap();
        assert_eq!(fs::read(third.backup.unwrap()).unwrap(), b"by someone else");
        assert_eq!(fs::read(base.join("mod.pack")).unwrap(), b"newer");
        assert_eq!(fs::read_dir(&base).unwrap().count(), 4);
        fs::remove_dir_all(&base).unwrap();
    }

    /// Reads this computer's own Steam: `cargo test --lib -- --ignored --nocapture real_steam`.
    #[test]
    #[ignore]
    fn real_steam_is_found() {
        let games = steam_games();
        assert!(!games.is_empty());
        for g in &games {
            let one = |k| vdf_values(g, k).into_iter().next().unwrap();
            let found = steam_packs(one("appid"), one("installdir")).unwrap();
            println!("{}: {} packs, {} launcher lists", one("name"), found.packs.len(), found.launcher.len());
            assert!(found.packs.iter().all(|p| pack_size(p.place.clone()).is_ok_and(|s| s == p.size)));
        }
    }

    #[test]
    fn installed_games_and_their_packs_are_listed() {
        let base = std::env::temp_dir().join(format!("tw-steam-{}", std::process::id()));
        let apps = base.join("steamapps");
        for dir in ["workshop/content/325610/42", "common/Some Game/data", "common/Other/data"] {
            fs::create_dir_all(apps.join(dir)).unwrap();
        }
        let manifest = "\"AppState\"\n{\n\t\"installdir\"\t\t\"Some Game\"\n}\n";
        fs::write(apps.join("appmanifest_325610.acf"), manifest).unwrap();
        fs::write(apps.join("appmanifest_1.acf"), manifest.replace("Some Game", "Other")).unwrap();
        fs::write(apps.join("workshop/appworkshop_325610.acf"), "acf").unwrap();
        fs::write(apps.join("workshop/content/325610/42/mod.pack"), b"123").unwrap();
        fs::write(apps.join("workshop/content/325610/42/mod.png"), b"x").unwrap();
        fs::write(apps.join("common/Some Game/data/data.pack"), b"1").unwrap();
        let libs = [base.clone(), base.clone()];
        assert_eq!(games_with_packs(&libs), vec![manifest.to_string()]);
        let found = packs_of(&libs, "325610", "Some Game").unwrap();
        assert_eq!(found.workshop, "acf");
        let list: Vec<_> = found.packs.iter().map(|p| (p.place.as_str(), p.size)).collect();
        assert_eq!(list, vec![("data:Some Game/data.pack", 1), ("workshop:42/mod.pack", 3)]);
        assert!(packs_of(&libs, "../1", "Some Game").is_err());
        assert!(packs_of(&libs, "325610", "../Some Game").is_err());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn steam_library_folders_are_read() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\Steam Library\"\n\t\t\"label\"\t\t\"\"\n\t}\n}\n";
        assert_eq!(library_paths(vdf), vec![PathBuf::from("D:\\Steam Library")]);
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
    fn only_the_two_gemini_paths_are_allowed() {
        assert!(gemini_path_allowed("GET", "/v1beta/models?pageSize=1000"));
        assert!(gemini_path_allowed("POST", "/v1beta/models/gemini-flash-latest:generateContent"));
        for (m, p) in [
            ("GET", "/v1beta/models"),
            ("GET", "/v1beta/files"),
            ("POST", "/v1beta/models?pageSize=1000"),
            ("POST", "/v1beta/models/:generateContent"),
            ("POST", "/v1beta/models/../files:generateContent"),
            ("POST", "/v1beta/models/a?key=1:generateContent"),
            ("DELETE", "/v1beta/models/a:generateContent"),
        ] {
            assert!(!gemini_path_allowed(m, p), "{m} {p}");
        }
    }

    #[test]
    fn keys_are_read_from_env_file() {
        let dir = std::env::temp_dir().join(format!("tw-key-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(".env"), "OTHER=1\nDEEPL_API_KEY=\"abc:fx\"\nGEMINI_API_KEY=xyz\n").unwrap();
        assert_eq!(key_from_env_file(&dir.join(".env"), "DEEPL_API_KEY").as_deref(), Some("abc:fx"));
        assert_eq!(key_from_env_file(&dir.join(".env"), "GEMINI_API_KEY").as_deref(), Some("xyz"));
        assert_eq!(key_from_env_file(&dir.join(".env"), "API_KEY"), None);
        assert_eq!(key_from_env_file(&dir.join("missing"), "DEEPL_API_KEY"), None);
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
            gemini_request,
            gemini_key_status,
            gemini_key_save,
            gemini_key_clear,
            list_files,
            read_file,
            write_file,
            remove_file,
            open_external,
            list_external,
            read_external,
            pack_size,
            steam_games,
            steam_packs,
            pack_read,
            install_mod,
            latest_release
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
