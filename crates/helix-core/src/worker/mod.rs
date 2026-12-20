pub mod container;
pub mod delegate;
pub mod git_sync;
pub mod mcp;
pub mod peer;
pub mod ssh;
pub mod tokens;
pub mod ws_mcp;

pub use container::{
    build_run_args, parse_mapped_port, sanitize_container_name, ActiveWorkerContainer,
    CliContainerRuntime, ContainerLaunchRequest, ContainerProfileConfig, ContainerRuntime,
    StartedContainer, DEFAULT_CONTAINER_PORT, DEFAULT_CONTAINER_RUNTIME,
};
pub use delegate::{
    default_remote_working_dir, delegate_remote_task, delegate_remote_task_with_context,
    delegate_remote_task_with_transports, DelegateRemoteTaskInput, DelegateRemoteTaskResult,
    RemoteDelegationSnapshot, RemoteDelegationTracker, WorkerDelegationContext,
};
pub use mcp::WorkerMcpServer;
pub use git_sync::{
    create_detached_worktree, create_git_bundle, create_git_bundle_bytes, delete_local_ref,
    delete_remote_branch, fetch_git_bundle, fetch_remote_branch, push_ephemeral_branch,
    remove_worktree, resolve_commit_sha, resolve_repo_root, snapshot_working_tree, GitSnapshot,
};
pub use peer::{
    resolve_effective_permission_mode, resolve_run_working_dir, PeerWorkerManager, RemoteSyncSpec,
    RemoteTaskAccepted, RemoteTaskSpec,
};
pub use ssh::{
    allocate_local_loopback_port, build_ssh_launch_args, build_ssh_remote_launch_command,
    build_ssh_tunnel_args, poll_ssh_health, shell_single_quote, CliSshTransport, SshHealthInfo,
    SshTransport, SshTunnelHandle, SshTunnelManager, SshWorkerConfig, DEFAULT_SSH_BINARY,
    DEFAULT_SSH_REMOTE_BINARY, DEFAULT_SSH_REMOTE_PORT,
};
pub use tokens::TaskTokenRegistry;
pub use ws_mcp::WsMcpBridge;
