use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use thiserror::Error;

const KEYRING_SERVICE: &str = "dev.fleetdeck.app";

pub const SUPPORTED_ACCOUNTS: [&str; 6] =
    ["hetzner", "aws", "gcp", "vultr", "linode", "digitalocean"];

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

/// Where secrets are persisted: one string value per key, under one service.
/// `get` returns `Ok(None)` and `delete` returns `Ok(())` for a missing key.
pub trait SecretBackend: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, KeyringError>;
    fn set(&self, key: &str, value: &str) -> Result<(), KeyringError>;
    fn delete(&self, key: &str) -> Result<(), KeyringError>;
}

/// The host OS keyring (macOS Keychain, Windows Credential Manager,
/// Linux Secret Service) through the `keyring` crate.
pub struct OsBackend {
    service: String,
}

impl OsBackend {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    fn entry(&self, key: &str) -> Result<Entry, KeyringError> {
        Entry::new(&self.service, key).map_err(|e| KeyringError::Backend(e.to_string()))
    }
}

impl Default for OsBackend {
    fn default() -> Self {
        Self::new(KEYRING_SERVICE)
    }
}

impl SecretBackend for OsBackend {
    fn get(&self, key: &str) -> Result<Option<String>, KeyringError> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(KeyringError::Backend(e.to_string())),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), KeyringError> {
        self.entry(key)?
            .set_password(value)
            .map_err(|e| KeyringError::Backend(e.to_string()))
    }

    fn delete(&self, key: &str) -> Result<(), KeyringError> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(KeyringError::Backend(e.to_string())),
        }
    }
}

/// Thread-safe OS Keyring wrapper with an in-memory unlocked session cache
/// so macOS Keychain / Linux Secret Service don't prompt on every provider call.
#[derive(Clone)]
pub struct KeyringStore {
    backend: Arc<dyn SecretBackend>,
    cache: Arc<RwLock<HashMap<String, Option<ProviderCredentials>>>>,
}

impl Default for KeyringStore {
    fn default() -> Self {
        Self::with_backend(Arc::new(OsBackend::default()))
    }
}

impl KeyringStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_backend(backend: Arc<dyn SecretBackend>) -> Self {
        Self {
            backend,
            cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    fn validate_account(account: &str) -> Result<(), KeyringError> {
        if SUPPORTED_ACCOUNTS.contains(&account) {
            Ok(())
        } else {
            Err(KeyringError::UnsupportedAccount(account.to_string()))
        }
    }

    pub fn set_provider(
        &self,
        account: &str,
        creds: ProviderCredentials,
    ) -> Result<CredentialStatus, KeyringError> {
        Self::validate_account(account)?;
        let json = serde_json::to_string(&creds)?;
        self.backend.set(&format!("provider:{account}"), &json)?;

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
        self.backend.delete(&format!("provider:{account}"))?;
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

        let found = match self.backend.get(&format!("provider:{account}"))? {
            Some(raw) => Some(serde_json::from_str::<ProviderCredentials>(&raw)?),
            None => None,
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
    pub fn get_or_create_internal_secret(
        &self,
        key: &str,
        bytes_len: usize,
    ) -> Result<String, KeyringError> {
        let entry_key = format!("internal:{key}");
        match self.backend.get(&entry_key)? {
            Some(existing) if !existing.is_empty() => Ok(existing),
            _ => {
                let mut raw = vec![0u8; bytes_len];
                rand::fill(raw.as_mut_slice());
                let secret = hex::encode(raw);
                self.backend.set(&entry_key, &secret)?;
                Ok(secret)
            }
        }
    }
}

/// Test doubles and fixtures shared by this module's tests and the secret broker's.
#[cfg(test)]
pub(crate) mod test_support {
    use super::{KeyringError, ProviderCredentials, SecretBackend};
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    /// keyring 3.6.3 on Windows rejects a password whose UTF-16 encoding is longer
    /// than `CRED_MAX_CREDENTIAL_BLOB_SIZE` (2,560 bytes): `encode_utf16().count() * 2 > 2560`.
    pub(crate) const WINDOWS_MAX_UTF16_UNITS: usize = 1280;

    /// In-memory backend with the Windows Credential Manager size limit, which can be
    /// told to fail the n-th `set`.
    #[derive(Default)]
    pub(crate) struct MemoryBackend {
        entries: Mutex<HashMap<String, String>>,
        fail_set_in: Mutex<Option<usize>>,
    }

    impl MemoryBackend {
        pub(crate) fn new() -> Arc<Self> {
            Arc::new(Self::default())
        }

        /// The n-th `set` from now (1 = the next one) fails without writing.
        pub(crate) fn fail_nth_set(&self, n: usize) {
            assert!(n >= 1);
            *self.fail_set_in.lock().unwrap() = Some(n);
        }

        pub(crate) fn raw(&self, key: &str) -> Option<String> {
            self.entries.lock().unwrap().get(key).cloned()
        }

        /// Writes a value directly, bypassing the size limit and failure injection.
        pub(crate) fn insert_raw(&self, key: &str, value: &str) {
            self.entries
                .lock()
                .unwrap()
                .insert(key.to_string(), value.to_string());
        }

        pub(crate) fn remove_raw(&self, key: &str) {
            self.entries.lock().unwrap().remove(key);
        }

        pub(crate) fn keys(&self) -> Vec<String> {
            let mut keys: Vec<String> = self.entries.lock().unwrap().keys().cloned().collect();
            keys.sort();
            keys
        }
    }

    impl SecretBackend for MemoryBackend {
        fn get(&self, key: &str) -> Result<Option<String>, KeyringError> {
            Ok(self.raw(key))
        }

        fn set(&self, key: &str, value: &str) -> Result<(), KeyringError> {
            {
                let mut fail = self.fail_set_in.lock().unwrap();
                match *fail {
                    Some(1) => {
                        *fail = None;
                        return Err(KeyringError::Backend(format!(
                            "injected failure writing {key}"
                        )));
                    }
                    Some(n) => *fail = Some(n - 1),
                    None => {}
                }
            }
            if value.encode_utf16().count() > WINDOWS_MAX_UTF16_UNITS {
                return Err(KeyringError::Backend(
                    "Attribute 'password encoded as UTF-16' is longer than platform limit of 2560 chars"
                        .to_string(),
                ));
            }
            self.insert_raw(key, value);
            Ok(())
        }

        fn delete(&self, key: &str) -> Result<(), KeyringError> {
            self.remove_raw(key);
            Ok(())
        }
    }

    /// Deterministic filler from `alphabet` (a simple LCG; content only needs the right shape).
    pub(crate) fn filler(len: usize, alphabet: &str, seed: u64) -> String {
        let chars: Vec<char> = alphabet.chars().collect();
        let mut state = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (0..len)
            .map(|_| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                chars[((state >> 33) as usize) % chars.len()]
            })
            .collect()
    }

    const ALNUM: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const BASE64: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    pub(crate) const GCP_CLIENT_EMAIL: &str =
        "fleetdeck-provisioner@fleetdeck-test-project.iam.gserviceaccount.com";

    /// A service-account key file of the real shape with a 4096-bit RSA private key:
    /// a PKCS#8 DER of about 2,375 bytes is 3,168 base64 characters in 64-character lines.
    pub(crate) fn gcp_service_account_json() -> String {
        let body = filler(3168, BASE64, 7);
        let mut pem = String::from("-----BEGIN PRIVATE KEY-----\n");
        for line in body.as_bytes().chunks(64) {
            pem.push_str(std::str::from_utf8(line).unwrap());
            pem.push('\n');
        }
        pem.push_str("-----END PRIVATE KEY-----\n");
        let key = serde_json::json!({
            "type": "service_account",
            "project_id": "fleetdeck-test-project",
            "private_key_id": filler(40, "0123456789abcdef", 11),
            "private_key": pem,
            "client_email": GCP_CLIENT_EMAIL,
            "client_id": filler(21, "0123456789", 13),
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
            "client_x509_cert_url": format!(
                "https://www.googleapis.com/robot/v1/metadata/x509/{}",
                GCP_CLIENT_EMAIL.replace('@', "%40")
            ),
            "universe_domain": "googleapis.com",
        });
        serde_json::to_string_pretty(&key).unwrap()
    }

    pub(crate) struct Fixture {
        pub(crate) label: &'static str,
        pub(crate) account: &'static str,
        pub(crate) creds: ProviderCredentials,
        pub(crate) fingerprint: String,
    }

    fn token_fixture(label: &'static str, account: &'static str, seed: u64) -> Fixture {
        let token = filler(128, ALNUM, seed);
        let fingerprint = format!("{}••••{}", &token[..4], &token[124..]);
        Fixture {
            label,
            account,
            creds: ProviderCredentials::Token { token },
            fingerprint,
        }
    }

    fn aws_fixture(label: &'static str, session_token: Option<String>) -> Fixture {
        let access_key_id = format!("AKIA{}", filler(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 3));
        let fingerprint = format!("AKIA••••{}", &access_key_id[16..]);
        Fixture {
            label,
            account: "aws",
            creds: ProviderCredentials::AwsKeys {
                access_key_id,
                secret_access_key: filler(40, BASE64, 5),
                session_token,
            },
            fingerprint,
        }
    }

    /// Every credential shape FleetDeck accepts, at realistic maximum sizes.
    pub(crate) fn all_fixtures() -> Vec<Fixture> {
        vec![
            token_fixture("hetzner token", "hetzner", 1),
            token_fixture("vultr token", "vultr", 2),
            token_fixture("linode token", "linode", 4),
            token_fixture("digitalocean token", "digitalocean", 6),
            aws_fixture("aws keys", None),
            aws_fixture("aws keys with session token", Some(filler(2048, BASE64, 9))),
            Fixture {
                label: "gcp service account with projectId",
                account: "gcp",
                creds: ProviderCredentials::GcpServiceAccount {
                    service_account_key: gcp_service_account_json(),
                    project_id: Some("fleetdeck-test-project".to_string()),
                },
                fingerprint: "sa:fleetdeck-test-project".to_string(),
            },
            Fixture {
                label: "gcp service account without projectId",
                account: "gcp",
                creds: ProviderCredentials::GcpServiceAccount {
                    service_account_key: gcp_service_account_json(),
                    project_id: None,
                },
                fingerprint: GCP_CLIENT_EMAIL.to_string(),
            },
            Fixture {
                label: "gcp oauth access token",
                account: "gcp",
                creds: ProviderCredentials::GcpAccessToken {
                    access_token: format!("ya29.{}", filler(2043, ALNUM, 15)),
                    project_id: "fleetdeck-test-project".to_string(),
                },
                fingerprint: "oauth:fleetdeck-test-project".to_string(),
            },
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;

    fn utf16_len(s: &str) -> usize {
        s.encode_utf16().count()
    }

    #[test]
    fn windows_limited_backend_rejects_the_0_1_1_single_entry_gcp_service_account() {
        let sa = all_fixtures()
            .into_iter()
            .find(|f| f.label == "gcp service account without projectId")
            .unwrap();
        if let ProviderCredentials::GcpServiceAccount {
            service_account_key,
            ..
        } = &sa.creds
        {
            let key: serde_json::Value = serde_json::from_str(service_account_key).unwrap();
            let pem_len = key["private_key"].as_str().unwrap().len();
            assert!(
                (3200..3400).contains(&pem_len),
                "4096-bit PEM is ~3,300 chars, got {pem_len}"
            );
        }

        // 0.1.1 wrote the whole credential JSON to one `provider:<account>` entry.
        let single_entry = serde_json::to_string(&sa.creds).unwrap();
        assert!(utf16_len(&single_entry) > WINDOWS_MAX_UTF16_UNITS);
        let backend = MemoryBackend::new();
        let err = backend.set("provider:gcp", &single_entry).unwrap_err();
        assert!(
            err.to_string().contains("longer than platform limit"),
            "{err}"
        );
        assert_eq!(backend.raw("provider:gcp"), None);
    }

    #[test]
    fn memory_backend_models_the_windows_limit_exactly() {
        let backend = MemoryBackend::new();
        backend
            .set("k", &"a".repeat(WINDOWS_MAX_UTF16_UNITS))
            .expect("1,280 UTF-16 units fit");
        assert!(backend
            .set("k", &"a".repeat(WINDOWS_MAX_UTF16_UNITS + 1))
            .is_err());
        // A non-BMP char is two UTF-16 units.
        let surrogates = "😀".repeat(WINDOWS_MAX_UTF16_UNITS / 2) + "a";
        assert!(backend.set("k", &surrogates).is_err());
    }

    #[test]
    fn memory_backend_fails_the_nth_set_once() {
        let backend = MemoryBackend::new();
        backend.fail_nth_set(2);
        backend.set("a", "1").unwrap();
        assert!(backend.set("b", "2").is_err());
        backend.set("c", "3").unwrap();
        assert_eq!(backend.keys(), vec!["a".to_string(), "c".to_string()]);
    }

    #[test]
    fn small_token_round_trips_through_the_backend() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let fixture = all_fixtures().into_iter().next().unwrap();
        let status = store
            .set_provider(fixture.account, fixture.creds.clone())
            .unwrap();
        assert_eq!(
            status.fingerprint.as_deref(),
            Some(fixture.fingerprint.as_str())
        );

        let fresh = KeyringStore::with_backend(backend.clone());
        let read = fresh.get_provider(fixture.account).unwrap().unwrap();
        assert_eq!(read.fingerprint(), fixture.fingerprint);

        fresh.delete_provider(fixture.account).unwrap();
        assert!(backend.keys().is_empty());
        assert!(KeyringStore::with_backend(backend)
            .get_provider(fixture.account)
            .unwrap()
            .is_none());
    }

    #[test]
    fn internal_secret_is_created_once_in_the_backend() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let first = store
            .get_or_create_internal_secret("convex_instance_secret", 32)
            .unwrap();
        assert_eq!(first.len(), 64);
        assert_eq!(
            backend.raw("internal:convex_instance_secret"),
            Some(first.clone())
        );
        let second = KeyringStore::with_backend(backend)
            .get_or_create_internal_secret("convex_instance_secret", 32)
            .unwrap();
        assert_eq!(first, second);
    }

    #[test]
    fn unsupported_account_is_rejected() {
        let store = KeyringStore::with_backend(MemoryBackend::new());
        assert!(matches!(
            store.get_provider("azure"),
            Err(KeyringError::UnsupportedAccount(_))
        ));
    }
}
