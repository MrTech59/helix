use std::sync::Arc;

use helix_core::db::Db;
use helix_core::events::EventSink;
use helix_core::filesystem::FilesystemListResponse;
use helix_core::service::AcpSessionManager;
use helix_core::worker::project_sync::{
    browse_remote_worker_directory as core_browse_remote_worker_directory,
    list_remote_worker_projects as core_list_remote_worker_projects,
    preview_project_sync as core_preview_project_sync,
    pull_project_from_worker as core_pull_project_from_worker,
    push_project_to_worker as core_push_project_to_worker, ProjectSyncPreview, ProjectSyncRequest,
    ProjectSyncResult, RemoteProjectSummary,
};
use tauri::State;

#[tauri::command]
pub async fn list_remote_worker_projects(
    db: State<'_, Db>,
    acp_manager: State<'_, Arc<AcpSessionManager>>,
    node_id: String,
) -> Result<Vec<RemoteProjectSummary>, String> {
    core_list_remote_worker_projects(
        &db,
        &acp_manager.secret_store,
        &acp_manager.ssh_tunnels,
        &node_id,
    )
    .await
}

#[tauri::command]
pub async fn browse_remote_worker_directory(
    db: State<'_, Db>,
    acp_manager: State<'_, Arc<AcpSessionManager>>,
    node_id: String,
    path: Option<String>,
) -> Result<FilesystemListResponse, String> {
    core_browse_remote_worker_directory(
        &db,
        &acp_manager.secret_store,
        &acp_manager.ssh_tunnels,
        &node_id,
        path,
    )
    .await
}

#[tauri::command]
pub async fn preview_project_sync(
    db: State<'_, Db>,
    acp_manager: State<'_, Arc<AcpSessionManager>>,
    request: ProjectSyncRequest,
) -> Result<ProjectSyncPreview, String> {
    core_preview_project_sync(
        &db,
        &acp_manager.secret_store,
        &acp_manager.ssh_tunnels,
        request,
    )
    .await
}

#[tauri::command]
pub async fn push_project_to_worker(
    db: State<'_, Db>,
    acp_manager: State<'_, Arc<AcpSessionManager>>,
    event_sink: State<'_, Arc<dyn EventSink>>,
    request: ProjectSyncRequest,
) -> Result<ProjectSyncResult, String> {
    core_push_project_to_worker(
        &db,
        &acp_manager.secret_store,
        &acp_manager.ssh_tunnels,
        &acp_manager.attachment_store,
        Some(event_sink.inner()),
        request,
    )
    .await
}

#[tauri::command]
pub async fn pull_project_from_worker(
    db: State<'_, Db>,
    acp_manager: State<'_, Arc<AcpSessionManager>>,
    event_sink: State<'_, Arc<dyn EventSink>>,
    request: ProjectSyncRequest,
) -> Result<ProjectSyncResult, String> {
    core_pull_project_from_worker(
        &db,
        &acp_manager.secret_store,
        &acp_manager.ssh_tunnels,
        &acp_manager.attachment_store,
        Some(event_sink.inner()),
        request,
    )
    .await
}
