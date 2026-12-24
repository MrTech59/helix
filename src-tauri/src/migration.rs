use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const LEGACY_APP_IDENTIFIER: &str = "com.justim.helix";
pub const MIGRATION_MARKER_FILENAME: &str = ".migrated-from-com.justim.helix";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MigrationOutcome {
    /// New directory already has a database or migration marker, so nothing was changed.
    AlreadyMigrated,
    /// Legacy directory does not exist or has no files to migrate.
    NoLegacyData,
    /// Legacy directory was atomically renamed into the new directory location.
    MovedDirectory,
    /// Legacy directory contents were copied into the new directory location.
    CopiedContents,
}

/// Migrate legacy `com.justim.helix` app data into `new_app_dir` if `new_app_dir` does not
/// yet contain `db_filename` (or the migration marker).
///
/// Strategy:
/// 1. If `new_app_dir` already contains `db_filename` or the migration marker, do nothing.
/// 2. Locate the sibling legacy directory `<parent>/com.justim.helix`. If it does not exist,
///    is identical to `new_app_dir`, or is empty, do nothing.
/// 3. If `new_app_dir` does not exist (or exists and is completely empty), try an atomic
///    `fs::rename` first so large files (attachments, voice models) move instantly without
///    duplicating disk usage.
/// 4. If `fs::rename` is not possible (non-empty destination, cross-device move, or lock),
///    recursively copy missing files from `legacy_dir` into `new_app_dir` without overwriting
///    any existing files.
/// 5. Write a marker file in `new_app_dir` so migration never re-runs.
pub fn migrate_legacy_app_data_dir(
    new_app_dir: &Path,
    db_filename: &str,
) -> io::Result<MigrationOutcome> {
    if new_app_dir.join(db_filename).exists()
        || new_app_dir.join(MIGRATION_MARKER_FILENAME).exists()
    {
        return Ok(MigrationOutcome::AlreadyMigrated);
    }

    let Some(parent) = new_app_dir.parent() else {
        return Ok(MigrationOutcome::NoLegacyData);
    };
    let legacy_dir = parent.join(LEGACY_APP_IDENTIFIER);
    if legacy_dir == new_app_dir || !legacy_dir.is_dir() {
        return Ok(MigrationOutcome::NoLegacyData);
    }

    if is_dir_empty(&legacy_dir)? {
        return Ok(MigrationOutcome::NoLegacyData);
    }

    let new_exists = new_app_dir.exists();
    let can_try_rename = if !new_exists {
        true
    } else if new_app_dir.is_dir() && is_dir_empty(new_app_dir)? {
        // Remove empty destination dir so `rename` can replace it cleanly.
        fs::remove_dir(new_app_dir).is_ok()
    } else {
        false
    };

    if can_try_rename {
        if fs::rename(&legacy_dir, new_app_dir).is_ok() {
            let _ = write_marker(new_app_dir);
            return Ok(MigrationOutcome::MovedDirectory);
        }
    }

    fs::create_dir_all(new_app_dir)?;
    copy_dir_missing_entries(&legacy_dir, new_app_dir)?;
    let _ = write_marker(new_app_dir);
    Ok(MigrationOutcome::CopiedContents)
}

/// Remove the stale macOS LaunchAgent plist created under the legacy `com.justim.helix`
/// bundle identifier, if present. Returns `true` if a legacy plist was found and removed.
pub fn cleanup_legacy_macos_launch_agent_in(home_dir: &Path) -> bool {
    let plist_path: PathBuf = home_dir
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{}.plist", LEGACY_APP_IDENTIFIER));
    if plist_path.is_file() {
        fs::remove_file(&plist_path).is_ok()
    } else {
        false
    }
}

fn is_dir_empty(dir: &Path) -> io::Result<bool> {
    Ok(fs::read_dir(dir)?.next().is_none())
}

fn write_marker(dir: &Path) -> io::Result<()> {
    fs::write(
        dir.join(MIGRATION_MARKER_FILENAME),
        format!("migrated from {}\n", LEGACY_APP_IDENTIFIER),
    )
}

fn copy_dir_missing_entries(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());

        if file_type.is_dir() {
            copy_dir_missing_entries(&src_path, &dst_path)?;
        } else if file_type.is_file() {
            if !dst_path.exists() {
                fs::copy(&src_path, &dst_path)?;
            }
        }
    }
    Ok(())
}
