use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};

use helix_core::auth::SCOPE_WORKER_EXEC;
use helix_core::worker::project_sync::{
    apply_project_db_bundle, browse_remote_worker_directory, delete_files_from_dir,
    export_project_db_bundle, get_project_db_summary, list_local_directories_for_worker,
    list_local_projects_summary, list_remote_worker_projects, preview_project_sync,
    pull_project_from_worker, push_project_to_worker, read_file_batch_from_dir,
    scan_project_file_manifest, write_file_batch_to_dir, BrowseDirRequest, BundleExportRequest,
    BundleImportRequest, DbSummaryRequest, FileBatchDownloadRequest, FileBatchUploadRequest,
    FileDeleteRequest, ManifestRequest, ProjectSyncRequest,
};

use crate::{require_auth_scope, ServerState};

const PROJECT_SYNC_BODY_LIMIT_BYTES: usize = 64 * 1024 * 1024; // 64 MB

pub fn project_sync_routes() -> Router<Arc<ServerState>> {
    Router::new()
        .route("/api/worker/projects", get(worker_list_projects))
        .route(
            "/api/worker/projects/browse-dir",
            post(worker_browse_dir),
        )
        .route(
            "/api/worker/projects/manifest",
            post(worker_project_manifest),
        )
        .route(
            "/api/worker/projects/db-summary",
            post(worker_project_db_summary),
        )
        .route(
            "/api/worker/projects/files/upload",
            post(worker_upload_files).layer(DefaultBodyLimit::max(PROJECT_SYNC_BODY_LIMIT_BYTES)),
        )
        .route(
            "/api/worker/projects/files/download",
            post(worker_download_files),
        )
        .route(
            "/api/worker/projects/files/delete",
            post(worker_delete_files),
        )
        .route(
            "/api/worker/projects/bundle/export",
            post(worker_export_bundle),
        )
        .route(
            "/api/worker/projects/bundle/import",
            post(worker_import_bundle).layer(DefaultBodyLimit::max(PROJECT_SYNC_BODY_LIMIT_BYTES)),
        )
}

async fn worker_list_projects(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let list = list_local_projects_summary(&state.db)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(list).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_browse_dir(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: BrowseDirRequest = serde_json::from_slice(&body).unwrap_or(BrowseDirRequest {
        path: None,
    });
    let listing = list_local_directories_for_worker(req.path.as_deref())
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(listing).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_project_manifest(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: ManifestRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid ManifestRequest: {}", e) })),
        )
    })?;
    let manifest = scan_project_file_manifest(&req.working_dir, &req.options)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(manifest).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_project_db_summary(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: DbSummaryRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid DbSummaryRequest: {}", e) })),
        )
    })?;
    let summary = get_project_db_summary(&state.db, &req.project_id)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(summary).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_upload_files(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: FileBatchUploadRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid FileBatchUploadRequest: {}", e) })),
        )
    })?;
    let resp = write_file_batch_to_dir(&req.working_dir, &req.files)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(resp).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_download_files(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: FileBatchDownloadRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid FileBatchDownloadRequest: {}", e) })),
        )
    })?;
    let resp = read_file_batch_from_dir(&req.working_dir, &req.rel_paths)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(resp).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_delete_files(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: FileDeleteRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid FileDeleteRequest: {}", e) })),
        )
    })?;
    let resp = delete_files_from_dir(&req.working_dir, &req.rel_paths)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(resp).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_export_bundle(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: BundleExportRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid BundleExportRequest: {}", e) })),
        )
    })?;
    let bundle = export_project_db_bundle(
        &state.db,
        &state.acp_manager.attachment_store,
        &req.project_id,
    )
    .await
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(bundle).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

async fn worker_import_bundle(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth_scope(&headers, &state, SCOPE_WORKER_EXEC).await?;
    let req: BundleImportRequest = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("Invalid BundleImportRequest: {}", e) })),
        )
    })?;
    let resp = apply_project_db_bundle(
        &state.db,
        &state.acp_manager.attachment_store,
        req.bundle,
        &req.target_working_dir,
    )
    .await
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;
    let val = serde_json::to_value(resp).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })?;
    Ok(Json(val))
}

/// Experimental RPC commands for project sync with remote workers.
/// Returns `None` if `command` is not a project-sync command.
pub async fn try_dispatch_rpc(
    state: &ServerState,
    command: &str,
    args: &Value,
) -> Option<Result<Value, String>> {
    let db = &state.db;
    let acp = &state.acp_manager;
    match command {
        "list_remote_worker_projects" => {
            let node_id = match args.get("nodeId").and_then(|v| v.as_str()) {
                Some(s) if !s.trim().is_empty() => s.to_string(),
                _ => return Some(Err("Missing required argument 'nodeId'".to_string())),
            };
            Some(
                list_remote_worker_projects(db, &acp.secret_store, &acp.ssh_tunnels, &node_id)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
            )
        }
        "browse_remote_worker_directory" => {
            let node_id = match args.get("nodeId").and_then(|v| v.as_str()) {
                Some(s) if !s.trim().is_empty() => s.to_string(),
                _ => return Some(Err("Missing required argument 'nodeId'".to_string())),
            };
            let path = args
                .get("path")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned);
            Some(
                browse_remote_worker_directory(
                    db,
                    &acp.secret_store,
                    &acp.ssh_tunnels,
                    &node_id,
                    path,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
            )
        }
        "preview_project_sync" => {
            let req_val = args.get("request").cloned().unwrap_or_else(|| args.clone());
            let req: ProjectSyncRequest = match serde_json::from_value(req_val) {
                Ok(r) => r,
                Err(e) => return Some(Err(format!("Invalid ProjectSyncRequest: {}", e))),
            };
            Some(
                preview_project_sync(db, &acp.secret_store, &acp.ssh_tunnels, req)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
            )
        }
        "push_project_to_worker" => {
            let req_val = args.get("request").cloned().unwrap_or_else(|| args.clone());
            let req: ProjectSyncRequest = match serde_json::from_value(req_val) {
                Ok(r) => r,
                Err(e) => return Some(Err(format!("Invalid ProjectSyncRequest: {}", e))),
            };
            Some(
                push_project_to_worker(
                    db,
                    &acp.secret_store,
                    &acp.ssh_tunnels,
                    &acp.attachment_store,
                    Some(&state.event_sink),
                    req,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
            )
        }
        "pull_project_from_worker" => {
            let req_val = args.get("request").cloned().unwrap_or_else(|| args.clone());
            let req: ProjectSyncRequest = match serde_json::from_value(req_val) {
                Ok(r) => r,
                Err(e) => return Some(Err(format!("Invalid ProjectSyncRequest: {}", e))),
            };
            Some(
                pull_project_from_worker(
                    db,
                    &acp.secret_store,
                    &acp.ssh_tunnels,
                    &acp.attachment_store,
                    Some(&state.event_sink),
                    req,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
            )
        }
        _ => None,
    }
}
