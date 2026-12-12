use std::sync::{Arc, Mutex};

use helix_acp_harness_lib::acp::client::AcpClient;
use helix_acp_harness_lib::acp::protocol::SessionUpdate;
use helix_acp_harness_lib::acp::transports::TransportError;

const MOCK_ACP_SERVER: &str = r#"
import sys, json

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    method = req.get("method")
    req_id = req.get("id")
    if method == "initialize":
        send({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": 1,
                "agentInfo": {"name": "MockACP", "version": "0.1.0"},
                "agentCapabilities": {}
            }
        })
    elif method == "session/new":
        send({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "sessionId": "mock-sess-1",
                "configOptions": [
                    {
                        "id": "model",
                        "name": "Model",
                        "type": "select",
                        "currentValue": "m1",
                        "options": [
                            {"value": "m1", "name": "Model 1"},
                            {"value": "m2", "name": "Model 2"}
                        ]
                    }
                ]
            }
        })
    elif method == "session/set_config_option":
        val = req["params"]["value"]
        send({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "configOptions": [
                    {
                        "id": "model",
                        "name": "Model",
                        "type": "select",
                        "currentValue": val,
                        "options": [
                            {"value": "m1", "name": "Model 1"},
                            {"value": "m2", "name": "Model 2"}
                        ]
                    }
                ]
            }
        })
    elif method == "session/prompt":
        sid = req["params"]["sessionId"]
        # Send a server-to-client request to verify client replies without deadlocking
        send({"jsonrpc": "2.0", "id": 99, "method": "fs/read_text_file", "params": {}})
        err_reply = json.loads(sys.stdin.readline())
        assert err_reply["id"] == 99 and "error" in err_reply

        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {
                "sessionId": sid,
                "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Hello "}}
            }
        })
        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {
                "sessionId": sid,
                "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "world!"}}
            }
        })
        send({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {"stopReason": "end_turn"}
        })
"#;

#[tokio::test]
async fn acp_client_stdio_lifecycle_and_streaming() {
    let client = AcpClient::stdio(
        "python".to_string(),
        vec!["-u".to_string(), "-c".to_string(), MOCK_ACP_SERVER.to_string()],
        None,
    )
    .await
    .expect("spawn mock python ACP server");

    let init = client.initialize().await.expect("initialize");
    assert_eq!(init.agent_info.unwrap().name, "MockACP");

    let new_sess = client
        .session_new("C:\\temp".to_string())
        .await
        .expect("session_new");
    assert_eq!(new_sess.session_id, "mock-sess-1");
    assert_eq!(new_sess.resolved_config_options().len(), 1);
    assert_eq!(new_sess.resolved_config_options()[0].current_value, "m1");

    let updated_opts = client
        .set_config_option(
            "mock-sess-1".to_string(),
            "model".to_string(),
            "m2".to_string(),
        )
        .await
        .expect("set_config_option");
    assert_eq!(updated_opts[0].current_value, "m2");

    let deltas = Arc::new(Mutex::new(Vec::new()));
    let deltas_cb = deltas.clone();
    let res = client
        .prompt_streaming(
            "mock-sess-1".to_string(),
            "Hi".to_string(),
            move |u| {
                if let SessionUpdate::TextDelta { delta } = u {
                    deltas_cb.lock().unwrap().push(delta);
                }
            },
        )
        .await
        .expect("prompt_streaming");

    assert_eq!(res.stop_reason.as_deref(), Some("end_turn"));
    assert_eq!(deltas.lock().unwrap().join(""), "Hello world!");

    client.close().await.expect("close");
}

#[tokio::test]
async fn acp_client_reports_stderr_on_early_exit() {
    let client = AcpClient::stdio(
        "python".to_string(),
        vec![
            "-c".to_string(),
            "import sys; sys.stderr.write('boom failure\\n'); sys.stderr.flush()".to_string(),
        ],
        None,
    )
    .await
    .expect("spawn failing process");

    let err = client.initialize().await.unwrap_err();
    match err {
        TransportError::NoResponseDetails(details) => {
            assert!(
                details.contains("boom failure"),
                "expected stderr details, got: {}",
                details
            );
        }
        TransportError::NoResponse => {
            // Also acceptable if stderr task had not flushed before EOF race.
        }
        other => panic!("unexpected error variant: {:?}", other),
    }
    let _ = client.close().await;
}
