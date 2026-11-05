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
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ProjectRoot::default())
        .manage(ExternalRoot::default())
        .invoke_handler(tauri::generate_handler![
            open_project,
            list_files,
            read_file,
            write_file,
            remove_file,
            open_external,
            list_external,
            read_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
