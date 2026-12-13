use crate::keyring_store::KeyringStore;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use std::net::SocketAddr;
use tokio::net::TcpListener;

#[derive(Clone)]
struct BrokerState {
    keyring: KeyringStore,
    launch_token: String,
}

pub struct RunningBroker {
    pub base_url: String,
    pub launch_token: String,
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

async fn get_credentials(
    State(state): State<BrokerState>,
    Path(account): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let expected = format!("Bearer {}", state.launch_token);
    let provided = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    match state.keyring.get_provider(&account) {
        Ok(Some(creds)) => (StatusCode::OK, Json(creds)).into_response(),
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(_) => StatusCode::BAD_REQUEST.into_response(),
    }
}

async fn health() -> impl IntoResponse {
    StatusCode::OK
}

/// Spawns the loopback-only HTTP secret broker bound to `127.0.0.1:0`.
/// Convex actions (`vaultCredentials`) call this with the ephemeral per-launch bearer token.
pub async fn start_broker(keyring: KeyringStore) -> Result<RunningBroker, std::io::Error> {
    let mut token_bytes = [0u8; 32];
    rand::fill(&mut token_bytes);
    let launch_token = hex::encode(token_bytes);

    let state = BrokerState {
        keyring,
        launch_token: launch_token.clone(),
    };

    let app = Router::new()
        .route("/health", get(health))
        .route("/credentials/{account}", get(get_credentials))
        .with_state(state);

    let listener = TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?;
    let addr = listener.local_addr()?;

    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    Ok(RunningBroker {
        base_url: format!("http://127.0.0.1:{}", addr.port()),
        launch_token,
    })
}
