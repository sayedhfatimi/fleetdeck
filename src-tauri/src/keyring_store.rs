use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use thiserror::Error;

const KEYRING_SERVICE: &str = "dev.fleetdeck.app";

pub const SUPPORTED_ACCOUNTS: [&str; 6] = [
    "hetzner",
    "aws",
    "gcp",
    "vultr",
    "linode",
    "digitalocean",
];

#[derive(Debug, Error)]
pub enum KeyringError {
    #[error("unsupported provider account: {0}")]
    UnsupportedAccount(String),
    #[error("keyring error: {0}")]
    Backend(String),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

/// Mirrors `@sayedhfatimi/convex-fleet`'s `ProviderCredentials` union.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ProviderCredentials {
    Token {
        token: String,
    },
    AwsKeys {
        #[serde(rename = "accessKeyId")]
        access_key_id: String,
        #[serde(rename = "secretAccessKey")]
        secret_access_key: String,
        #[serde(rename = "sessionToken", skip_serializing_if = "Option::is_none")]
        session_token: Option<String>,
    },
    GcpServiceAccount {
        #[serde(rename = "serviceAccountKey")]
        service_account_key: String,
        #[serde(rename = "projectId", skip_serializing_if = "Option::is_none")]
        project_id: Option<String>,
    },
    GcpAccessToken {
        #[serde(rename = "accessToken")]
        access_token: String,
        #[serde(rename = "projectId")]
        project_id: String,
    },
}

impl ProviderCredentials {
    /// Non-sensitive masked fingerprint shown in the Settings UI.
    pub fn fingerprint(&self) -> String {
        match self {
            ProviderCredentials::Token { token } => mask(token),
            ProviderCredentials::AwsKeys { access_key_id, .. } => mask(access_key_id),
            ProviderCredentials::GcpServiceAccount {
                service_account_key,
                project_id,
            } => {
                if let Some(pid) = project_id {
                    return format!("sa:{pid}");
                }
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(service_account_key) {
                    if let Some(email) = v.get("client_email").and_then(|e| e.as_str()) {
                        return email.to_string();
                    }
                }
                "service-account.json".to_string()
            }
            ProviderCredentials::GcpAccessToken { project_id, .. } => {
                format!("oauth:{project_id}")
            }
        }
    }
}

fn mask(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 8 {
        return "••••".to_string();
    }
    let prefix: String = chars[..4].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}••••{suffix}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    pub account: String,
    pub configured: bool,
    pub fingerprint: Option<String>,
}

/// Thread-safe OS Keyring wrapper with an in-memory unlocked session cache
/// so macOS Keychain / Linux Secret Service don't prompt on every provider call.
#[derive(Clone, Default)]
pub struct KeyringStore {
    cache: Arc<RwLock<HashMap<String, Option<ProviderCredentials>>>>,
}

impl KeyringStore {
    pub fn new() -> Self {
        Self::default()
    }

    fn validate_account(account: &str) -> Result<(), KeyringError> {
        if SUPPORTED_ACCOUNTS.contains(&account) {
            Ok(())
        } else {
            Err(KeyringError::UnsupportedAccount(account.to_string()))
        }
    }

    fn entry(key: &str) -> Result<Entry, KeyringError> {
        Entry::new(KEYRING_SERVICE, key).map_err(|e| KeyringError::Backend(e.to_string()))
    }

    pub fn set_provider(
        &self,
        account: &str,
        creds: ProviderCredentials,
    ) -> Result<CredentialStatus, KeyringError> {
        Self::validate_account(account)?;
        let json = serde_json::to_string(&creds)?;
        let entry = Self::entry(&format!("provider:{account}"))?;
        entry
            .set_password(&json)
            .map_err(|e| KeyringError::Backend(e.to_string()))?;

        let fingerprint = creds.fingerprint();
        if let Ok(mut guard) = self.cache.write() {
            guard.insert(account.to_string(), Some(creds));
        }

        Ok(CredentialStatus {
            account: account.to_string(),
            configured: true,
            fingerprint: Some(fingerprint),
        })
    }

    pub fn delete_provider(&self, account: &str) -> Result<(), KeyringError> {
        Self::validate_account(account)?;
        let entry = Self::entry(&format!("provider:{account}"))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(e) => return Err(KeyringError::Backend(e.to_string())),
        }
        if let Ok(mut guard) = self.cache.write() {
            guard.insert(account.to_string(), None);
        }
        Ok(())
    }

    pub fn get_provider(&self, account: &str) -> Result<Option<ProviderCredentials>, KeyringError> {
        Self::validate_account(account)?;
        if let Ok(guard) = self.cache.read() {
            if let Some(cached) = guard.get(account) {
                return Ok(cached.clone());
            }
        }

        let entry = Self::entry(&format!("provider:{account}"))?;
        let found = match entry.get_password() {
            Ok(raw) => Some(serde_json::from_str::<ProviderCredentials>(&raw)?),
            Err(keyring::Error::NoEntry) => None,
            Err(e) => return Err(KeyringError::Backend(e.to_string())),
        };

        if let Ok(mut guard) = self.cache.write() {
            guard.insert(account.to_string(), found.clone());
        }
        Ok(found)
    }

    pub fn list_status(&self) -> Vec<CredentialStatus> {
        SUPPORTED_ACCOUNTS
            .iter()
            .map(|account| match self.get_provider(account) {
                Ok(Some(creds)) => CredentialStatus {
                    account: (*account).to_string(),
                    configured: true,
                    fingerprint: Some(creds.fingerprint()),
                },
                _ => CredentialStatus {
                    account: (*account).to_string(),
                    configured: false,
                    fingerprint: None,
                },
            })
            .collect()
    }

    /// Reads or creates an internal secret stored in the OS keyring (e.g., local Convex instance secret).
    pub fn get_or_create_internal_secret(&self, key: &str, bytes_len: usize) -> Result<String, KeyringError> {
        let entry = Self::entry(&format!("internal:{key}"))?;
        match entry.get_password() {
            Ok(existing) if !existing.is_empty() => Ok(existing),
            Ok(_) | Err(keyring::Error::NoEntry) => {
                let mut raw = vec![0u8; bytes_len];
                rand::fill(raw.as_mut_slice());
                let secret = hex::encode(raw);
                entry
                    .set_password(&secret)
                    .map_err(|e| KeyringError::Backend(e.to_string()))?;
                Ok(secret)
            }
            Err(e) => Err(KeyringError::Backend(e.to_string())),
        }
    }
}
