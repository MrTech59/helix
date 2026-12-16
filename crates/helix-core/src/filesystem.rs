use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FilesystemEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FilesystemRoot {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FilesystemListResponse {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub roots: Vec<FilesystemRoot>,
    pub entries: Vec<FilesystemEntry>,
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Some(profile) = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(profile));
        }
        if let (Some(drive), Some(path)) = (
            std::env::var_os("HOMEDRIVE").filter(|v| !v.is_empty()),
            std::env::var_os("HOMEPATH").filter(|v| !v.is_empty()),
        ) {
            let mut combined = drive;
            combined.push(path);
            return Some(PathBuf::from(combined));
        }
        std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    }
}

fn format_display_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    {
        // Strip Windows verbatim prefix (\\?\C:\...) returned by fs::canonicalize
        if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{}", stripped);
        }
        if let Some(stripped) = raw.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    raw
}

fn normalize_existing_dir(path: &Path) -> PathBuf {
    match std::fs::canonicalize(path) {
        Ok(canon) => PathBuf::from(format_display_path(&canon)),
        Err(_) => path.to_path_buf(),
    }
}

fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        if let Some(home) = home_dir() {
            return home;
        }
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix(r"~\"))
    {
        if let Some(home) = home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn resolve_target_dir(path: Option<&str>) -> Result<PathBuf, String> {
    let requested = path.map(str::trim).filter(|s| !s.is_empty());
    let candidate = match requested {
        Some(raw) => expand_tilde(raw),
        None => {
            if let Some(home) = home_dir().filter(|p| p.is_dir()) {
                home
            } else if let Ok(cwd) = std::env::current_dir() {
                cwd
            } else {
                #[cfg(target_os = "windows")]
                {
                    PathBuf::from(r"C:\")
                }
                #[cfg(not(target_os = "windows"))]
                {
                    PathBuf::from("/")
                }
            }
        }
    };

    if candidate.is_dir() {
        return Ok(normalize_existing_dir(&candidate));
    }

    // If a file path was passed (e.g., an existing executable path), open its parent directory.
    if candidate.is_file() {
        if let Some(parent) = candidate.parent().filter(|p| p.is_dir()) {
            return Ok(normalize_existing_dir(parent));
        }
    }

    Err(format!(
        "Directory does not exist: {}",
        format_display_path(&candidate)
    ))
}

fn list_roots() -> Vec<FilesystemRoot> {
    let mut roots = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Some(home) = home_dir().filter(|p| p.is_dir()) {
        let home_str = format_display_path(&normalize_existing_dir(&home));
        seen.insert(home_str.clone());
        roots.push(FilesystemRoot {
            name: "Home".to_string(),
            path: home_str,
        });
    }

    #[cfg(target_os = "windows")]
    {
        for letter in b'A'..=b'Z' {
            let drive = format!(r"{}:\", letter as char);
            if Path::new(&drive).is_dir() && seen.insert(drive.clone()) {
                roots.push(FilesystemRoot {
                    name: drive.clone(),
                    path: drive,
                });
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let root = "/".to_string();
        if Path::new(&root).is_dir() && seen.insert(root.clone()) {
            roots.push(FilesystemRoot {
                name: "/".to_string(),
                path: root,
            });
        }
    }

    roots
}

pub fn list_filesystem_entries(
    path: Option<String>,
    include_files: bool,
    show_hidden: bool,
) -> Result<FilesystemListResponse, String> {
    let dir = resolve_target_dir(path.as_deref())?;
    let current_path = format_display_path(&dir);
    let parent_path = dir
        .parent()
        .filter(|p| !p.as_os_str().is_empty() && *p != dir.as_path())
        .map(format_display_path);

    let read_dir = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read directory '{}': {}", current_path, e))?;

    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if !show_hidden && name.starts_with('.') {
            continue;
        }
        let item_path = item.path();
        let is_dir = std::fs::metadata(&item_path)
            .map(|m| m.is_dir())
            .unwrap_or(false);
        if !is_dir && !include_files {
            continue;
        }
        entries.push(FilesystemEntry {
            name,
            path: format_display_path(&item_path),
            is_dir,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(FilesystemListResponse {
        current_path,
        parent_path,
        roots: list_roots(),
        entries,
    })
}

pub fn create_directory(parent_path: String, name: String) -> Result<FilesystemEntry, String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err("Folder name cannot be empty".to_string());
    }
    if trimmed_name == "."
        || trimmed_name == ".."
        || trimmed_name.contains('/')
        || trimmed_name.contains('\\')
        || trimmed_name.contains('\0')
    {
        return Err("Folder name cannot contain path separators or relative segments".to_string());
    }

    let parent = resolve_target_dir(Some(parent_path.as_str()))?;
    let target = parent.join(trimmed_name);
    if target.exists() {
        return Err(format!("'{}' already exists", trimmed_name));
    }

    std::fs::create_dir(&target)
        .map_err(|e| format!("Failed to create folder '{}': {}", trimmed_name, e))?;

    let normalized = normalize_existing_dir(&target);
    Ok(FilesystemEntry {
        name: trimmed_name.to_string(),
        path: format_display_path(&normalized),
        is_dir: true,
    })
}
