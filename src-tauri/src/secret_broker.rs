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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keyring_store::test_support::{all_fixtures, MemoryBackend};
    use reqwest::StatusCode as HttpStatus;

    /// Loopback requests must not go through a proxy from the environment.
    fn client() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().build().unwrap()
    }

    async fn get(
        broker: &RunningBroker,
        account: &str,
        token: &str,
    ) -> (HttpStatus, Option<serde_json::Value>) {
        let resp = client()
            .get(format!("{}/credentials/{account}", broker.base_url))
            .bearer_auth(token)
            .send()
            .await
            .expect("broker reachable");
        let status = resp.status();
        let body = if status == HttpStatus::OK {
            Some(resp.json().await.expect("JSON body"))
        } else {
            None
        };
        (status, body)
    }

    #[tokio::test]
    async fn serves_every_fixture_reassembled_and_404_after_delete() {
        for f in all_fixtures() {
            let backend = MemoryBackend::new();
            KeyringStore::with_backend(backend.clone())
                .set_provider(f.account, f.creds.clone())
                .unwrap();

            // A fresh store, so the broker reads (and reassembles) from the backend.
            let store = KeyringStore::with_backend(backend.clone());
            let broker = start_broker(store.clone()).await.unwrap();
            let (status, body) = get(&broker, f.account, &broker.launch_token).await;
            assert_eq!(status, HttpStatus::OK, "{}", f.label);
            assert_eq!(
                body.unwrap(),
                serde_json::to_value(&f.creds).unwrap(),
                "{}",
                f.label
            );

            store.delete_provider(f.account).unwrap();
            assert!(backend.keys().is_empty(), "{}", f.label);
            let (status, _) = get(&broker, f.account, &broker.launch_token).await;
            assert_eq!(status, HttpStatus::NOT_FOUND, "{}", f.label);

            // And a broker started after the delete finds nothing either.
            let broker = start_broker(KeyringStore::with_backend(backend))
                .await
                .unwrap();
            let (status, _) = get(&broker, f.account, &broker.launch_token).await;
            assert_eq!(status, HttpStatus::NOT_FOUND, "{}", f.label);
        }
    }

    #[tokio::test]
    async fn rejects_a_wrong_or_missing_token() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend);
        let f = all_fixtures().into_iter().next().unwrap();
        store.set_provider(f.account, f.creds).unwrap();
        let broker = start_broker(store).await.unwrap();

        let (status, _) = get(&broker, f.account, "not-the-launch-token").await;
        assert_eq!(status, HttpStatus::UNAUTHORIZED);

        // Same length as the real token, last character different.
        let mut near = broker.launch_token.clone();
        let last = if near.ends_with('0') { "1" } else { "0" };
        near.replace_range(near.len() - 1.., last);
        let (status, _) = get(&broker, f.account, &near).await;
        assert_eq!(status, HttpStatus::UNAUTHORIZED);

        let (status, _) = get(&broker, f.account, &broker.launch_token).await;
        assert_eq!(status, HttpStatus::OK);

        let resp = client()
            .get(format!("{}/credentials/{}", broker.base_url, f.account))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), HttpStatus::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn a_broken_chunk_set_is_400_not_404() {
        let backend = MemoryBackend::new();
        let gcp = all_fixtures()
            .into_iter()
            .find(|f| f.label == "gcp service account with projectId")
            .unwrap();
        KeyringStore::with_backend(backend.clone())
            .set_provider("gcp", gcp.creds)
            .unwrap();
        let chunk = backend
            .keys()
            .into_iter()
            .find(|k| k.ends_with(":1") && k.starts_with("provider:gcp:"))
            .expect("a second chunk");
        backend.remove_raw(&chunk);

        let broker = start_broker(KeyringStore::with_backend(backend.clone()))
            .await
            .unwrap();
        let (status, _) = get(&broker, "gcp", &broker.launch_token).await;
        assert_eq!(status, HttpStatus::BAD_REQUEST);

        // Unconfigured accounts are still a clean 404.
        let (status, _) = get(&broker, "hetzner", &broker.launch_token).await;
        assert_eq!(status, HttpStatus::NOT_FOUND);
    }
}
