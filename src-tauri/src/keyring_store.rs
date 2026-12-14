use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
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
    #[error("stored credential is unreadable: {0}")]
    Corrupt(String),
    /// UTF-16 units of the credential's JSON; the limit is `MAX_CHUNKS` chunks.
    #[error("credential too large to store: {0} characters, limit 64,000")]
    TooLarge(usize),
    /// An earlier read of this account failed (e.g. a denied keyring prompt);
    /// served from the session cache until a forced status read, save or remove.
    #[error("keyring unavailable: {0}")]
    Unavailable(String),
}

/// Longest value written to one keyring entry, in UTF-16 units: under keyring's
/// Windows limit of 1,280 (`CRED_MAX_CREDENTIAL_BLOB_SIZE` 2,560 bytes as UTF-16).
const CHUNK_MAX_UTF16_UNITS: usize = 1000;
/// Most chunks one credential may use (64,000 UTF-16 units), far above any real
/// credential. It also bounds the read and delete loops a stored header can drive.
const MAX_CHUNKS: usize = 64;
const CHUNKED_HEADER_PREFIX: &str = "fleetdeck-chunked:v1:";

fn provider_key(account: &str) -> String {
    format!("provider:{account}")
}

fn chunk_key(account: &str, generation: &str, index: usize) -> String {
    format!("provider:{account}:{generation}:{index}")
}

fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

fn new_generation() -> String {
    let mut raw = [0u8; 8];
    rand::fill(&mut raw);
    hex::encode(raw)
}

/// Splits `value` into pieces of at most `max_units` UTF-16 units, on `char`
/// boundaries so a surrogate pair is never split.
fn split_utf16_chunks(value: &str, max_units: usize) -> Vec<&str> {
    let mut chunks = Vec::new();
    let mut start = 0;
    let mut units = 0;
    for (offset, ch) in value.char_indices() {
        let width = ch.len_utf16();
        if units + width > max_units {
            chunks.push(&value[start..offset]);
            start = offset;
            units = 0;
        }
        units += width;
    }
    if start < value.len() {
        chunks.push(&value[start..]);
    }
    chunks
}

/// `fleetdeck-chunked:v1:<generation>:<count>:<total UTF-16 length>`
struct ChunkedHeader {
    generation: String,
    count: usize,
    total: usize,
}

impl ChunkedHeader {
    /// `None` when `raw` is not a header (a legacy JSON entry); an error when it
    /// claims to be one but is malformed.
    fn parse(raw: &str) -> Option<Result<Self, KeyringError>> {
        let rest = raw.strip_prefix(CHUNKED_HEADER_PREFIX)?;
        let malformed = || KeyringError::Corrupt("malformed chunked credential header".to_string());
        let parts: Vec<&str> = rest.split(':').collect();
        let [generation, count, total] = parts.as_slice() else {
            return Some(Err(malformed()));
        };
        if generation.is_empty() || !generation.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(Err(malformed()));
        }
        let (Ok(count), Ok(total)) = (count.parse::<usize>(), total.parse::<usize>()) else {
            return Some(Err(malformed()));
        };
        // Each chunk holds 1 to CHUNK_MAX_UTF16_UNITS units, so a header outside these
        // bounds is corrupt; this also keeps a corrupt count from driving a huge
        // read or delete loop.
        let fits = count
            .checked_mul(CHUNK_MAX_UTF16_UNITS)
            .is_none_or(|capacity| total <= capacity);
        if count == 0 || count > MAX_CHUNKS || count > total || !fits {
            return Some(Err(malformed()));
        }
        Some(Ok(Self {
            generation: (*generation).to_string(),
            count,
            total,
        }))
    }

    fn encode(&self) -> String {
        format!(
            "{CHUNKED_HEADER_PREFIX}{}:{}:{}",
            self.generation, self.count, self.total
        )
    }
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

/// One account's cached read.
#[derive(Clone)]
enum Cached {
    Present(ProviderCredentials),
    Absent,
    /// The read failed (a denied prompt, a locked keyring, a corrupt value), at
    /// that time: unforced reads are served this for `UNAVAILABLE_TTL`, then
    /// ask the keyring again; a forced read, save or remove replaces it.
    Unavailable(String, Instant),
}

/// How long a failed read is served from the cache to unforced reads (the
/// secret broker, the initial load, focus re-reads): a dismissed prompt comes
/// back at most once a minute, and a keyring that becomes available is picked
/// up within a minute.
const UNAVAILABLE_TTL: Duration = Duration::from_secs(60);

impl Cached {
    fn of(read: &Result<Option<ProviderCredentials>, KeyringError>, now: Instant) -> Self {
        match read {
            Ok(Some(creds)) => Cached::Present(creds.clone()),
            Ok(None) => Cached::Absent,
            Err(err) => Cached::Unavailable(err.to_string(), now),
        }
    }

    /// Whether an unforced read may be served this entry at `now`.
    fn fresh(&self, now: Instant) -> bool {
        match self {
            Cached::Unavailable(_, at) => now.saturating_duration_since(*at) < UNAVAILABLE_TTL,
            _ => true,
        }
    }

    fn to_result(&self) -> Result<Option<ProviderCredentials>, KeyringError> {
        match self {
            Cached::Present(creds) => Ok(Some(creds.clone())),
            Cached::Absent => Ok(None),
            Cached::Unavailable(reason, _) => Err(KeyringError::Unavailable(reason.clone())),
        }
    }
}

/// Test-only hook run after each account of a forced read, and with
/// `FORCED_ARRIVED` once a forced read has recorded what it saw on arrival.
#[cfg(test)]
type ForcedHook = Arc<dyn Fn(&str) + Send + Sync>;
#[cfg(test)]
const FORCED_ARRIVED: &str = "<arrived>";

/// The last finished forced status read.
#[derive(Default)]
struct ForcedRead {
    /// How many forced reads have finished.
    finished: u64,
    /// The write counter when the last one started.
    started_at_write: u64,
    result: Vec<CredentialStatus>,
}

/// Thread-safe OS Keyring wrapper with an in-memory unlocked session cache
/// so macOS Keychain / Linux Secret Service don't prompt on every provider call.
/// Failed reads are cached too, so a denied prompt isn't shown again by every
/// status refresh.
#[derive(Clone)]
pub struct KeyringStore {
    backend: Arc<dyn SecretBackend>,
    cache: Arc<RwLock<HashMap<String, Cached>>>,
    storage_lock: Arc<Mutex<()>>,
    forced_flight: Arc<Mutex<()>>,
    forced_done: Arc<Mutex<ForcedRead>>,
    /// Bumped by every save and remove: a forced read that started before a
    /// write isn't reused by one that arrived after it.
    writes: Arc<AtomicU64>,
    clock: Arc<dyn Fn() -> Instant + Send + Sync>,
    /// Test-only: runs after each account of a forced read (outside the lock).
    #[cfg(test)]
    forced_hook: Option<ForcedHook>,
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
            storage_lock: Arc::new(Mutex::new(())),
            forced_flight: Arc::new(Mutex::new(())),
            forced_done: Arc::new(Mutex::new(ForcedRead::default())),
            writes: Arc::new(AtomicU64::new(0)),
            clock: Arc::new(Instant::now),
            #[cfg(test)]
            forced_hook: None,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_forced_hook(mut self, hook: ForcedHook) -> Self {
        self.forced_hook = Some(hook);
        self
    }

    /// The same store reading time from `clock` (tests move it).
    #[cfg(test)]
    pub(crate) fn with_clock(mut self, clock: Arc<dyn Fn() -> Instant + Send + Sync>) -> Self {
        self.clock = clock;
        self
    }

    fn validate_account(account: &str) -> Result<(), KeyringError> {
        if SUPPORTED_ACCOUNTS.contains(&account) {
            Ok(())
        } else {
            Err(KeyringError::UnsupportedAccount(account.to_string()))
        }
    }

    /// Saves a credential. Per the chunked-keyring-credentials decision, JSON of at
    /// most `CHUNK_MAX_UTF16_UNITS` goes in `provider:<account>` as is; longer JSON is
    /// written as chunks first and the header last, then the previous generation's
    /// chunks are deleted, so a failed write leaves the previous credential readable.
    pub fn set_provider(
        &self,
        account: &str,
        creds: ProviderCredentials,
    ) -> Result<CredentialStatus, KeyringError> {
        Self::validate_account(account)?;
        let result = self.store_provider(account, creds);
        self.writes.fetch_add(1, Ordering::SeqCst);
        if result.is_err() {
            // Whatever is stored now, the next read asks the keyring again.
            if let Ok(mut guard) = self.cache.write() {
                guard.remove(account);
            }
        }
        result
    }

    fn store_provider(
        &self,
        account: &str,
        creds: ProviderCredentials,
    ) -> Result<CredentialStatus, KeyringError> {
        let json = serde_json::to_string(&creds)?;
        let units = utf16_len(&json);
        if units > MAX_CHUNKS * CHUNK_MAX_UTF16_UNITS {
            return Err(KeyringError::TooLarge(units));
        }
        let header_key = provider_key(account);
        let _guard = self.lock_storage();

        // An unreadable previous value only means its chunks (if any) can't be found
        // to clean up; it must not block replacing it.
        let previous = self
            .backend
            .get(&header_key)
            .ok()
            .flatten()
            .and_then(|raw| ChunkedHeader::parse(&raw))
            .and_then(Result::ok);

        if utf16_len(&json) <= CHUNK_MAX_UTF16_UNITS {
            self.set_header(&header_key, &json)?;
        } else {
            let generation = loop {
                let candidate = new_generation();
                if previous.as_ref().map(|p| &p.generation) != Some(&candidate) {
                    break candidate;
                }
            };
            let chunks = split_utf16_chunks(&json, CHUNK_MAX_UTF16_UNITS);
            for (index, chunk) in chunks.iter().enumerate() {
                if let Err(err) = self
                    .backend
                    .set(&chunk_key(account, &generation, index), chunk)
                {
                    self.delete_chunks_best_effort(account, &generation, index);
                    return Err(err);
                }
            }
            let header = ChunkedHeader {
                generation: generation.clone(),
                count: chunks.len(),
                total: utf16_len(&json),
            };
            // If the header names the new generation, the save succeeded, even if
            // the write reported an error; deleting its chunks would destroy it.
            if let Err(err) = self.set_header(&header_key, &header.encode()) {
                self.delete_chunks_best_effort(account, &generation, chunks.len());
                return Err(err);
            }
        }

        // The new credential is in place; a chunk left behind here is an accepted
        // orphan (see the decision's consequences), not a failed save.
        if let Some(previous) = previous {
            self.delete_chunks_best_effort(account, &previous.generation, previous.count);
        }

        let fingerprint = creds.fingerprint();
        if let Ok(mut guard) = self.cache.write() {
            guard.insert(account.to_string(), Cached::Present(creds));
        }

        Ok(CredentialStatus {
            account: account.to_string(),
            configured: true,
            fingerprint: Some(fingerprint),
        })
    }

    /// Removes the header, then the chunks it named. Once the header is gone the
    /// credential no longer exists, so the delete succeeds; chunks that can't be
    /// deleted are logged and left as orphans (accepted by the decision), rather than
    /// leaving a header that reads as corrupt and can't be removed from Settings. If
    /// the header can't be read (e.g. a non-UTF-8 value, or a denied macOS Keychain
    /// prompt), it is still deleted, as 0.1.x did without reading.
    pub fn delete_provider(&self, account: &str) -> Result<(), KeyringError> {
        Self::validate_account(account)?;
        let header_key = provider_key(account);
        let _guard = self.lock_storage();
        let (header, warning) = self.header_for_delete(account);
        let result = self.backend.delete(&header_key);
        self.writes.fetch_add(1, Ordering::SeqCst);
        if let (Ok(()), Some(warning)) = (&result, warning) {
            eprintln!("{warning}");
        }
        if result.is_ok() {
            if let Some(header) = header {
                self.delete_chunks_best_effort(account, &header.generation, header.count);
            }
        }
        if let Ok(mut guard) = self.cache.write() {
            match result {
                Ok(()) => guard.insert(account.to_string(), Cached::Absent),
                Err(_) => guard.remove(account),
            };
        }
        result
    }

    /// The header a delete should clean up after, and a warning (key names only,
    /// never values or backend error text) when it can't be read: a malformed or
    /// unreadable header names no chunks, so any it named are left as orphans.
    fn header_for_delete(&self, account: &str) -> (Option<ChunkedHeader>, Option<String>) {
        let header_key = provider_key(account);
        let unreadable = || {
            Some(format!(
                "FleetDeck keyring: couldn't read {header_key} before deleting it; any \
                 chunks it named ({header_key}:<generation>:<n>) are left as orphans"
            ))
        };
        match self.backend.get(&header_key) {
            Err(_) => (None, unreadable()),
            Ok(None) => (None, None),
            Ok(Some(raw)) => match ChunkedHeader::parse(&raw) {
                None => (None, None),
                Some(Ok(header)) => (Some(header), None),
                Some(Err(_)) => (None, unreadable()),
            },
        }
    }

    /// Reads a credential, from the session cache when present. A chunked credential
    /// with a missing chunk, a wrong length or a malformed header is an error, never
    /// `Ok(None)`. A failed read is cached and served as `Unavailable` for up to
    /// `UNAVAILABLE_TTL`, or until a forced status read, a save or a remove.
    pub fn get_provider(&self, account: &str) -> Result<Option<ProviderCredentials>, KeyringError> {
        Self::validate_account(account)?;
        if let Some(cached) = self.fresh_cached(account) {
            return cached;
        }
        self.read_and_cache(account, false)
    }

    /// The cached read for an unforced read, unless absent or expired.
    fn fresh_cached(
        &self,
        account: &str,
    ) -> Option<Result<Option<ProviderCredentials>, KeyringError>> {
        let now = (self.clock)();
        let guard = self.cache.read().ok()?;
        let cached = guard.get(account)?;
        cached.fresh(now).then(|| cached.to_result())
    }

    /// Reads the keyring and caches the outcome. Unforced, a fresh entry that
    /// another read cached while this one waited for the lock is used instead.
    fn read_and_cache(
        &self,
        account: &str,
        force: bool,
    ) -> Result<Option<ProviderCredentials>, KeyringError> {
        let _guard = self.lock_storage();
        if !force {
            if let Some(cached) = self.fresh_cached(account) {
                return cached;
            }
        }
        let found = self.read_provider(account);
        if let Ok(mut guard) = self.cache.write() {
            guard.insert(account.to_string(), Cached::of(&found, (self.clock)()));
        }
        found
    }

    fn read_provider(&self, account: &str) -> Result<Option<ProviderCredentials>, KeyringError> {
        let Some(raw) = self.backend.get(&provider_key(account))? else {
            return Ok(None);
        };
        let json = match ChunkedHeader::parse(&raw) {
            None => raw,
            Some(header) => {
                let header = header?;
                let mut json = String::new();
                for index in 0..header.count {
                    match self
                        .backend
                        .get(&chunk_key(account, &header.generation, index))?
                    {
                        Some(chunk) => json.push_str(&chunk),
                        None => {
                            return Err(KeyringError::Corrupt(format!(
                                "chunk {index} of {} is missing",
                                header.count
                            )))
                        }
                    }
                }
                let length = utf16_len(&json);
                if length != header.total {
                    return Err(KeyringError::Corrupt(format!(
                        "chunks hold {length} UTF-16 units, header says {}",
                        header.total
                    )));
                }
                json
            }
        };
        Ok(Some(serde_json::from_str::<ProviderCredentials>(&json)?))
    }

    /// Writes `provider:<account>`. A write can land even though it reported an
    /// error (e.g. a lost D-Bus reply), so on error the entry is re-read: if it now
    /// holds `value`, the write succeeded.
    fn set_header(&self, header_key: &str, value: &str) -> Result<(), KeyringError> {
        match self.backend.set(header_key, value) {
            Ok(()) => Ok(()),
            Err(err) => match self.backend.get(header_key) {
                Ok(Some(stored)) if stored == value => Ok(()),
                _ => Err(err),
            },
        }
    }

    fn delete_chunks_best_effort(&self, account: &str, generation: &str, count: usize) {
        for index in 0..count {
            let key = chunk_key(account, generation, index);
            if let Err(err) = self.backend.delete(&key) {
                eprintln!("FleetDeck keyring: left orphaned chunk {key}: {err}");
            }
        }
    }

    /// Serialises multi-entry reads and writes so a reader never sees a header whose
    /// chunks another thread is replacing.
    ///
    /// Cost (accepted): the lock is held across blocking keyring calls, so one slow
    /// operation (a macOS Keychain prompt waiting on the user, a slow D-Bus call)
    /// stalls every other uncached read, save and delete, for every account,
    /// including the secret broker's reads, until it finishes. Cached reads don't
    /// take the lock.
    fn lock_storage(&self) -> std::sync::MutexGuard<'_, ()> {
        self.storage_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Each account's status. Unforced, it is served from the session cache where
    /// it can be (so no prompt); `force` reads the keyring again and replaces it.
    pub fn list_status(&self, force: bool) -> Vec<CredentialStatus> {
        if force {
            self.forced_status()
        } else {
            Self::statuses(|account| self.get_provider(account))
        }
    }

    /// A forced status read, single-flight per store: one that arrives while
    /// another is in progress waits for it, then returns its result if that read
    /// started at or after the last save or remove this one saw on arrival (the
    /// write counter); otherwise it reads the keyring itself, so a save or remove
    /// that landed mid-read is never hidden by a stale result.
    fn forced_status(&self) -> Vec<CredentialStatus> {
        let seen_finished = self.forced_lock().finished;
        let seen_write = self.writes.load(Ordering::SeqCst);
        #[cfg(test)]
        if let Some(hook) = &self.forced_hook {
            hook(FORCED_ARRIVED);
        }
        let _flight = self
            .forced_flight
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        {
            // Reuse a read that finished while this one waited, but only if it
            // started after every save or remove this one knows of.
            let done = self.forced_lock();
            if done.finished != seen_finished && done.started_at_write >= seen_write {
                return done.result.clone();
            }
        }
        let started_at_write = self.writes.load(Ordering::SeqCst);
        let statuses = Self::statuses(|account| {
            let read = self.read_and_cache(account, true);
            #[cfg(test)]
            if let Some(hook) = &self.forced_hook {
                hook(account);
            }
            read
        });
        let mut done = self.forced_lock();
        done.finished += 1;
        done.started_at_write = started_at_write;
        done.result = statuses.clone();
        statuses
    }

    /// The last finished forced read.
    fn forced_lock(&self) -> std::sync::MutexGuard<'_, ForcedRead> {
        self.forced_done
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn statuses(
        read: impl Fn(&str) -> Result<Option<ProviderCredentials>, KeyringError>,
    ) -> Vec<CredentialStatus> {
        SUPPORTED_ACCOUNTS
            .iter()
            .map(|account| match read(account) {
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
    use std::collections::HashSet;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    /// keyring 3.6.3 on Windows rejects a password whose UTF-16 encoding is longer
    /// than `CRED_MAX_CREDENTIAL_BLOB_SIZE` (2,560 bytes): `encode_utf16().count() * 2 > 2560`.
    pub(crate) const WINDOWS_MAX_UTF16_UNITS: usize = 1280;

    /// In-memory backend with the Windows Credential Manager size limit, which can be
    /// told to fail the n-th `set` (before or after writing) and to fail reads of a key.
    #[derive(Default)]
    pub(crate) struct MemoryBackend {
        entries: Mutex<HashMap<String, String>>,
        /// (sets left until the failing one, whether that set writes before failing)
        fail_set_in: Mutex<Option<(usize, bool)>>,
        failing_gets: Mutex<HashSet<String>>,
        get_calls: AtomicUsize,
        slow_gets: Mutex<Option<std::time::Duration>>,
        delete_calls: AtomicUsize,
        /// Deletes left until the failing one.
        fail_delete_in: Mutex<Option<usize>>,
    }

    impl MemoryBackend {
        pub(crate) fn new() -> Arc<Self> {
            Arc::new(Self::default())
        }

        /// The n-th `set` from now (1 = the next one) fails without writing.
        pub(crate) fn fail_nth_set(&self, n: usize) {
            assert!(n >= 1);
            *self.fail_set_in.lock().unwrap() = Some((n, false));
        }

        /// The n-th `set` from now stores its value and then reports an error, as a
        /// keyring call whose reply is lost (e.g. a D-Bus timeout) would.
        pub(crate) fn fail_nth_set_after_writing(&self, n: usize) {
            assert!(n >= 1);
            *self.fail_set_in.lock().unwrap() = Some((n, true));
        }

        /// Every `get` of `key` fails (e.g. BadEncoding, or a denied macOS prompt).
        pub(crate) fn fail_gets_of(&self, key: &str) {
            self.failing_gets.lock().unwrap().insert(key.to_string());
        }

        /// The n-th `delete` from now (1 = the next one) fails without deleting.
        /// Reads of `key` work again.
        pub(crate) fn allow_gets_of(&self, key: &str) {
            self.failing_gets.lock().unwrap().remove(key);
        }

        /// Every `get` takes this long (a prompt waiting on the user).
        pub(crate) fn slow_gets(&self, delay: std::time::Duration) {
            *self.slow_gets.lock().unwrap() = Some(delay);
        }

        /// How many `get`s reached the backend (each would be an OS prompt).
        pub(crate) fn get_calls(&self) -> usize {
            self.get_calls.load(Ordering::SeqCst)
        }

        pub(crate) fn fail_nth_delete(&self, n: usize) {
            assert!(n >= 1);
            *self.fail_delete_in.lock().unwrap() = Some(n);
        }

        pub(crate) fn delete_calls(&self) -> usize {
            self.delete_calls.load(Ordering::SeqCst)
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
            self.get_calls.fetch_add(1, Ordering::SeqCst);
            let delay = *self.slow_gets.lock().unwrap();
            if let Some(delay) = delay {
                std::thread::sleep(delay);
            }
            if self.failing_gets.lock().unwrap().contains(key) {
                return Err(KeyringError::Backend(format!(
                    "injected failure reading {key}"
                )));
            }
            Ok(self.raw(key))
        }

        fn set(&self, key: &str, value: &str) -> Result<(), KeyringError> {
            {
                let mut fail = self.fail_set_in.lock().unwrap();
                match *fail {
                    Some((1, writes)) => {
                        *fail = None;
                        if writes {
                            self.insert_raw(key, value);
                        }
                        return Err(KeyringError::Backend(format!(
                            "injected failure writing {key}"
                        )));
                    }
                    Some((n, writes)) => *fail = Some((n - 1, writes)),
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
            self.delete_calls.fetch_add(1, Ordering::SeqCst);
            {
                let mut fail = self.fail_delete_in.lock().unwrap();
                match *fail {
                    Some(1) => {
                        *fail = None;
                        return Err(KeyringError::Backend(format!(
                            "injected failure deleting {key}"
                        )));
                    }
                    Some(n) => *fail = Some(n - 1),
                    None => {}
                }
            }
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
        let ProviderCredentials::GcpServiceAccount {
            service_account_key,
            ..
        } = &sa.creds
        else {
            panic!("fixture is not a service account");
        };
        let key: serde_json::Value = serde_json::from_str(service_account_key).unwrap();
        let pem_len = key["private_key"].as_str().unwrap().len();
        assert!(
            (3200..3400).contains(&pem_len),
            "4096-bit PEM is ~3,300 chars, got {pem_len}"
        );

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

    // ---- Chunked storage (decision: chunked-keyring-credentials) ----

    const HEADER_PREFIX: &str = "fleetdeck-chunked:v1:";

    fn fixture(label: &str) -> Fixture {
        all_fixtures()
            .into_iter()
            .find(|f| f.label == label)
            .unwrap_or_else(|| panic!("no fixture {label}"))
    }

    fn json_of(creds: &ProviderCredentials) -> serde_json::Value {
        serde_json::to_value(creds).unwrap()
    }

    /// Parses a header independently of the implementation: (generation, count, total).
    fn parse_header(value: &str) -> (String, usize, usize) {
        let rest = value
            .strip_prefix(HEADER_PREFIX)
            .unwrap_or_else(|| panic!("not a chunked header: {value}"));
        let parts: Vec<&str> = rest.split(':').collect();
        assert_eq!(parts.len(), 3, "header {value}");
        assert!(!parts[0].is_empty() && parts[0].chars().all(|c| c.is_ascii_hexdigit()));
        (
            parts[0].to_string(),
            parts[1].parse().unwrap(),
            parts[2].parse().unwrap(),
        )
    }

    fn chunk_keys(account: &str, generation: &str, count: usize) -> Vec<String> {
        (0..count)
            .map(|i| format!("provider:{account}:{generation}:{i}"))
            .collect()
    }

    fn sa_with_project() -> Fixture {
        fixture("gcp service account with projectId")
    }

    #[test]
    fn every_fixture_round_trips_with_its_fingerprint() {
        for f in all_fixtures() {
            let backend = MemoryBackend::new();
            let store = KeyringStore::with_backend(backend.clone());
            let status = store
                .set_provider(f.account, f.creds.clone())
                .unwrap_or_else(|e| panic!("{}: set failed: {e}", f.label));
            assert!(status.configured, "{}", f.label);
            assert_eq!(
                status.fingerprint.as_deref(),
                Some(f.fingerprint.as_str()),
                "{}",
                f.label
            );

            // A fresh store bypasses the session cache and reads the backend.
            let fresh = KeyringStore::with_backend(backend.clone());
            let read = fresh
                .get_provider(f.account)
                .unwrap_or_else(|e| panic!("{}: get failed: {e}", f.label))
                .unwrap_or_else(|| panic!("{}: not found", f.label));
            assert_eq!(json_of(&read), json_of(&f.creds), "{}", f.label);
            assert_eq!(read.fingerprint(), f.fingerprint, "{}", f.label);
            let listed = fresh
                .list_status(false)
                .into_iter()
                .find(|s| s.account == f.account)
                .unwrap();
            assert!(listed.configured, "{}", f.label);
            assert_eq!(
                listed.fingerprint.as_deref(),
                Some(f.fingerprint.as_str()),
                "{}",
                f.label
            );

            fresh.delete_provider(f.account).unwrap();
            assert!(
                backend.keys().is_empty(),
                "{}: left {:?}",
                f.label,
                backend.keys()
            );
            assert!(KeyringStore::with_backend(backend)
                .get_provider(f.account)
                .unwrap()
                .is_none());
        }
    }

    #[test]
    fn small_credentials_are_stored_as_a_single_legacy_entry() {
        let mut checked = Vec::new();
        for f in all_fixtures() {
            let json = serde_json::to_string(&f.creds).unwrap();
            if utf16_len(&json) > 1000 {
                continue;
            }
            checked.push(f.label);
            let backend = MemoryBackend::new();
            KeyringStore::with_backend(backend.clone())
                .set_provider(f.account, f.creds.clone())
                .unwrap();
            let key = format!("provider:{}", f.account);
            assert_eq!(backend.keys(), vec![key.clone()], "{}", f.label);
            assert_eq!(backend.raw(&key), Some(json), "{}", f.label);
        }
        // The four provider tokens and AWS keys without a session token.
        assert_eq!(checked.len(), 5, "{checked:?}");
    }

    #[test]
    fn large_credentials_are_chunked_per_the_decision() {
        let mut checked = Vec::new();
        for f in all_fixtures() {
            let json = serde_json::to_string(&f.creds).unwrap();
            if utf16_len(&json) <= 1000 {
                continue;
            }
            checked.push(f.label);
            let backend = MemoryBackend::new();
            KeyringStore::with_backend(backend.clone())
                .set_provider(f.account, f.creds.clone())
                .unwrap();
            let header = backend.raw(&format!("provider:{}", f.account)).unwrap();
            let (generation, count, total) = parse_header(&header);
            assert_eq!(total, utf16_len(&json), "{}", f.label);
            assert_eq!(count, utf16_len(&json).div_ceil(1000), "{}", f.label);
            let keys = chunk_keys(f.account, &generation, count);
            let mut joined = String::new();
            for key in &keys {
                let chunk = backend
                    .raw(key)
                    .unwrap_or_else(|| panic!("{}: missing {key}", f.label));
                assert!(utf16_len(&chunk) <= 1000, "{}: {key} too long", f.label);
                joined.push_str(&chunk);
            }
            assert_eq!(joined, json, "{}", f.label);
            let mut expected = keys.clone();
            expected.push(format!("provider:{}", f.account));
            expected.sort();
            assert_eq!(backend.keys(), expected, "{}", f.label);
        }
        // AWS with a session token, both GCP service accounts and the GCP OAuth token.
        assert_eq!(checked.len(), 4, "{checked:?}");
    }

    #[test]
    fn credentials_at_the_threshold_split_on_char_boundaries() {
        // Exactly 1,000 units stays a single entry; 1,001 is chunked.
        for (pad, chunked) in [(1000usize, false), (1001, true)] {
            let overhead = utf16_len(r#"{"token":""}"#);
            let creds = ProviderCredentials::Token {
                token: "t".repeat(pad - overhead),
            };
            let backend = MemoryBackend::new();
            KeyringStore::with_backend(backend.clone())
                .set_provider("hetzner", creds)
                .unwrap();
            let header = backend.raw("provider:hetzner").unwrap();
            assert_eq!(header.starts_with(HEADER_PREFIX), chunked, "{pad} units");
        }

        // A surrogate pair straddling the 1,000-unit boundary is never split:
        // `{"token":"` is 10 units, so 989 `a`s put the first 😀 on units 999-1000
        // and chunk 0 must end one unit early.
        let token = format!("{}{}", "a".repeat(989), "😀".repeat(600));
        let creds = ProviderCredentials::Token { token };
        let backend = MemoryBackend::new();
        KeyringStore::with_backend(backend.clone())
            .set_provider("vultr", creds.clone())
            .unwrap();
        let (generation, count, total) = parse_header(&backend.raw("provider:vultr").unwrap());
        assert_eq!(total, utf16_len(&serde_json::to_string(&creds).unwrap()));
        let keys = chunk_keys("vultr", &generation, count);
        let first = backend.raw(&keys[0]).unwrap();
        assert_eq!(utf16_len(&first), 999);
        assert!(first.ends_with('a'));
        assert!(backend.raw(&keys[1]).unwrap().starts_with('😀'));
        for key in &keys {
            assert!(utf16_len(&backend.raw(key).unwrap()) <= 1000);
        }
        let read = KeyringStore::with_backend(backend)
            .get_provider("vultr")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&creds));
    }

    #[test]
    fn split_never_breaks_a_surrogate_pair() {
        assert_eq!(split_utf16_chunks("ab😀cd", 3), vec!["ab", "😀c", "d"]);
        assert_eq!(split_utf16_chunks("😀😀", 2), vec!["😀", "😀"]);
        assert_eq!(split_utf16_chunks("abc", 3), vec!["abc"]);
        assert!(split_utf16_chunks("", 3).is_empty());
    }

    #[test]
    fn legacy_single_entry_json_reads_back() {
        for f in all_fixtures() {
            // As 0.1.x wrote it (macOS and Linux accepted any size).
            let backend = MemoryBackend::new();
            backend.insert_raw(
                &format!("provider:{}", f.account),
                &serde_json::to_string(&f.creds).unwrap(),
            );
            let store = KeyringStore::with_backend(backend.clone());
            let read = store.get_provider(f.account).unwrap().unwrap();
            assert_eq!(json_of(&read), json_of(&f.creds), "{}", f.label);
            assert_eq!(read.fingerprint(), f.fingerprint, "{}", f.label);
            store.delete_provider(f.account).unwrap();
            assert!(backend.keys().is_empty(), "{}", f.label);
        }
    }

    #[test]
    fn overwriting_chunked_with_chunked_removes_the_old_generation() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        store.set_provider("gcp", sa_with_project().creds).unwrap();
        let (old_gen, old_count, _) = parse_header(&backend.raw("provider:gcp").unwrap());

        let oauth = fixture("gcp oauth access token");
        store.set_provider("gcp", oauth.creds.clone()).unwrap();
        let (new_gen, new_count, _) = parse_header(&backend.raw("provider:gcp").unwrap());
        assert_ne!(old_gen, new_gen);
        for key in chunk_keys("gcp", &old_gen, old_count) {
            assert_eq!(backend.raw(&key), None, "old chunk {key} left behind");
        }
        let mut expected = chunk_keys("gcp", &new_gen, new_count);
        expected.push("provider:gcp".to_string());
        expected.sort();
        assert_eq!(backend.keys(), expected);
        let read = KeyringStore::with_backend(backend)
            .get_provider("gcp")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&oauth.creds));
    }

    #[test]
    fn overwriting_chunked_with_small_removes_all_chunks() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let session = fixture("aws keys with session token");
        store.set_provider("aws", session.creds).unwrap();
        assert!(backend.keys().len() > 1);

        let plain = fixture("aws keys");
        store.set_provider("aws", plain.creds.clone()).unwrap();
        assert_eq!(backend.keys(), vec!["provider:aws".to_string()]);
        assert_eq!(
            backend.raw("provider:aws"),
            Some(serde_json::to_string(&plain.creds).unwrap())
        );
    }

    #[test]
    fn a_failed_chunked_write_keeps_the_previous_credential() {
        let new = sa_with_project();
        let new_json = serde_json::to_string(&new.creds).unwrap();
        let new_count = utf16_len(&new_json).div_ceil(1000);
        // Previous credential: legacy single entry, or chunked.
        for previous in [fixture("gcp oauth access token"), {
            let mut small = fixture("gcp oauth access token");
            small.creds = ProviderCredentials::GcpAccessToken {
                access_token: "ya29.short".to_string(),
                project_id: "p".to_string(),
            };
            small.fingerprint = "oauth:p".to_string();
            small
        }] {
            // Fail on the first chunk, a middle chunk, the last chunk and the header.
            for fail_at in [1, 2, new_count, new_count + 1] {
                let backend = MemoryBackend::new();
                let store = KeyringStore::with_backend(backend.clone());
                store.set_provider("gcp", previous.creds.clone()).unwrap();
                let before = backend.keys();

                backend.fail_nth_set(fail_at);
                assert!(
                    store.set_provider("gcp", new.creds.clone()).is_err(),
                    "write failing at set {fail_at} must report an error"
                );
                // The previous credential is still what the keyring holds, and the
                // failed write left no chunks behind.
                assert_eq!(backend.keys(), before, "fail at set {fail_at}");
                let read = KeyringStore::with_backend(backend.clone())
                    .get_provider("gcp")
                    .unwrap()
                    .unwrap();
                assert_eq!(
                    json_of(&read),
                    json_of(&previous.creds),
                    "fail at set {fail_at}"
                );
                // And the session cache didn't take the failed value either.
                let cached = store.get_provider("gcp").unwrap().unwrap();
                assert_eq!(json_of(&cached), json_of(&previous.creds));
            }
        }
    }

    #[test]
    fn a_header_write_that_lands_but_reports_an_error_is_a_save() {
        let new = sa_with_project();
        let new_count = utf16_len(&serde_json::to_string(&new.creds).unwrap()).div_ceil(1000);
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let previous = fixture("gcp oauth access token");
        store.set_provider("gcp", previous.creds).unwrap();
        let (old_gen, old_count, _) = parse_header(&backend.raw("provider:gcp").unwrap());

        // The header is stored, then its reply is lost.
        backend.fail_nth_set_after_writing(new_count + 1);
        let status = store
            .set_provider("gcp", new.creds.clone())
            .expect("the header landed, so the save succeeded");
        assert_eq!(
            status.fingerprint.as_deref(),
            Some(new.fingerprint.as_str())
        );

        // The new credential is intact and the old generation is gone.
        let (new_gen, count, _) = parse_header(&backend.raw("provider:gcp").unwrap());
        assert_ne!(new_gen, old_gen);
        for key in chunk_keys("gcp", &old_gen, old_count) {
            assert_eq!(backend.raw(&key), None, "old chunk {key} left behind");
        }
        let mut expected = chunk_keys("gcp", &new_gen, count);
        expected.push("provider:gcp".to_string());
        expected.sort();
        assert_eq!(backend.keys(), expected);
        let read = KeyringStore::with_backend(backend)
            .get_provider("gcp")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&new.creds));
        let cached = store.get_provider("gcp").unwrap().unwrap();
        assert_eq!(json_of(&cached), json_of(&new.creds));
    }

    #[test]
    fn a_single_entry_write_that_lands_but_reports_an_error_is_a_save() {
        let small = ProviderCredentials::GcpAccessToken {
            access_token: "ya29.short".to_string(),
            project_id: "p".to_string(),
        };
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        store.set_provider("gcp", sa_with_project().creds).unwrap();

        // The single entry is stored, then its reply is lost.
        backend.fail_nth_set_after_writing(1);
        let status = store
            .set_provider("gcp", small.clone())
            .expect("the entry landed, so the save succeeded");
        assert_eq!(status.fingerprint.as_deref(), Some("oauth:p"));
        // The previous generation's chunks are gone and the cache holds the new value.
        assert_eq!(backend.keys(), vec!["provider:gcp".to_string()]);
        let cached = store.get_provider("gcp").unwrap().unwrap();
        assert_eq!(json_of(&cached), json_of(&small));

        // A single-entry write that really failed is still an error and keeps the
        // previous credential.
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let previous = sa_with_project();
        store.set_provider("gcp", previous.creds.clone()).unwrap();
        let before = backend.keys();
        backend.fail_nth_set(1);
        assert!(store.set_provider("gcp", small).is_err());
        assert_eq!(backend.keys(), before);
        let read = KeyringStore::with_backend(backend)
            .get_provider("gcp")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&previous.creds));
    }

    fn stored_chunked_gcp() -> (Arc<MemoryBackend>, String, usize) {
        let backend = MemoryBackend::new();
        KeyringStore::with_backend(backend.clone())
            .set_provider("gcp", sa_with_project().creds)
            .unwrap();
        let (generation, count, _) = parse_header(&backend.raw("provider:gcp").unwrap());
        (backend, generation, count)
    }

    #[test]
    fn a_missing_chunk_is_an_error_not_none() {
        let (backend, generation, count) = stored_chunked_gcp();
        backend.remove_raw(&format!("provider:gcp:{generation}:{}", count - 1));
        let store = KeyringStore::with_backend(backend);
        let err = store.get_provider("gcp").unwrap_err();
        assert!(matches!(err, KeyringError::Corrupt(_)), "{err}");
        // Settings keeps showing an unreadable credential as not configured.
        let status = store
            .list_status(false)
            .into_iter()
            .find(|s| s.account == "gcp")
            .unwrap();
        assert!(!status.configured);
    }

    #[test]
    fn a_length_mismatch_is_an_error() {
        let (backend, generation, count) = stored_chunked_gcp();
        let header = backend.raw("provider:gcp").unwrap();
        let (_, _, total) = parse_header(&header);
        backend.insert_raw(
            "provider:gcp",
            &format!("{HEADER_PREFIX}{generation}:{count}:{}", total + 1),
        );
        let err = KeyringStore::with_backend(backend.clone())
            .get_provider("gcp")
            .unwrap_err();
        assert!(matches!(err, KeyringError::Corrupt(_)), "{err}");

        // A truncated chunk is caught the same way.
        backend.insert_raw("provider:gcp", &header);
        let first = format!("provider:gcp:{generation}:0");
        let mut chunk = backend.raw(&first).unwrap();
        chunk.pop();
        backend.insert_raw(&first, &chunk);
        let err = KeyringStore::with_backend(backend)
            .get_provider("gcp")
            .unwrap_err();
        assert!(matches!(err, KeyringError::Corrupt(_)), "{err}");
    }

    #[test]
    fn a_malformed_header_is_an_error() {
        for header in [
            "fleetdeck-chunked:v1:",
            "fleetdeck-chunked:v1:abc:x:10",
            "fleetdeck-chunked:v1:abc:0:0",
            "fleetdeck-chunked:v1::1:10",
            "fleetdeck-chunked:v1:zz:1:10",
            "fleetdeck-chunked:v1:abc:1:10:extra",
            // More chunks than units, or more units than the chunks can hold.
            "fleetdeck-chunked:v1:abc:5:4",
            "fleetdeck-chunked:v1:abc:4000000000:3900",
            "fleetdeck-chunked:v1:abc:1:1001",
            "fleetdeck-chunked:v1:abc:3:3001",
            "fleetdeck-chunked:v1:abc:18446744073709551615:3900",
            // Above the 64-chunk cap, even when count and total agree.
            "fleetdeck-chunked:v1:abc:65:64001",
            "fleetdeck-chunked:v1:abc:4000000000:4000000000",
        ] {
            let backend = MemoryBackend::new();
            backend.insert_raw("provider:gcp", header);
            let err = KeyringStore::with_backend(backend.clone())
                .get_provider("gcp")
                .unwrap_err();
            assert!(matches!(err, KeyringError::Corrupt(_)), "{header}: {err}");
            // It can still be deleted (the header alone, no chunk loop) or overwritten.
            KeyringStore::with_backend(backend.clone())
                .delete_provider("gcp")
                .unwrap();
            assert!(backend.keys().is_empty(), "{header}");
            assert_eq!(backend.delete_calls(), 1, "{header}");
        }
    }

    #[test]
    fn a_credential_needing_more_than_64_chunks_is_refused_before_writing() {
        let overhead = utf16_len(r#"{"token":""}"#);
        let token = |units: usize| ProviderCredentials::Token {
            token: "t".repeat(units - overhead),
        };

        // 64,000 units is the most that fits: exactly 64 chunks.
        let backend = MemoryBackend::new();
        KeyringStore::with_backend(backend.clone())
            .set_provider("hetzner", token(64_000))
            .unwrap();
        let (_, count, total) = parse_header(&backend.raw("provider:hetzner").unwrap());
        assert_eq!((count, total), (64, 64_000));
        assert!(KeyringStore::with_backend(backend)
            .get_provider("hetzner")
            .unwrap()
            .is_some());

        // One more unit is refused, nothing is written, the previous one survives.
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let previous = sa_with_project();
        store
            .set_provider("hetzner", previous.creds.clone())
            .unwrap();
        let before = backend.keys();
        let err = store.set_provider("hetzner", token(64_001)).unwrap_err();
        assert!(matches!(err, KeyringError::TooLarge(64_001)), "{err}");
        assert_eq!(
            err.to_string(),
            "credential too large to store: 64001 characters, limit 64,000"
        );
        assert_eq!(backend.keys(), before);
        let read = KeyringStore::with_backend(backend)
            .get_provider("hetzner")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&previous.creds));
    }

    #[test]
    fn headers_at_the_count_bounds_parse() {
        for (header, count, total) in [
            ("fleetdeck-chunked:v1:abc:1:1", 1, 1),
            ("fleetdeck-chunked:v1:abc:1:1000", 1, 1000),
            ("fleetdeck-chunked:v1:abc:4:4", 4, 4),
            ("fleetdeck-chunked:v1:abc:4:4000", 4, 4000),
            ("fleetdeck-chunked:v1:abc:64:64000", 64, 64000),
        ] {
            let parsed = ChunkedHeader::parse(header).unwrap().unwrap();
            assert_eq!((parsed.count, parsed.total), (count, total), "{header}");
        }
    }

    #[test]
    fn an_unreadable_entry_can_still_be_deleted() {
        // Legacy or chunked: if the header can't be read, the header entry is still
        // removed (as 0.1.x did, without reading) and the delete succeeds.
        let legacy = MemoryBackend::new();
        legacy.insert_raw(
            "provider:gcp",
            &serde_json::to_string(&sa_with_project().creds).unwrap(),
        );
        let (chunked, generation, count) = stored_chunked_gcp();
        for (backend, left) in [
            (legacy, Vec::new()),
            (chunked, chunk_keys("gcp", &generation, count)),
        ] {
            let store = KeyringStore::with_backend(backend.clone());
            backend.fail_gets_of("provider:gcp");
            assert!(store.get_provider("gcp").is_err());
            store
                .delete_provider("gcp")
                .expect("the header entry was removed");
            assert_eq!(backend.raw("provider:gcp"), None);
            // Chunks are deleted only when a header was read; these are orphans.
            let mut left = left;
            left.sort();
            assert_eq!(backend.keys(), left);
            assert!(store.get_provider("gcp").unwrap().is_none());
        }
    }

    #[test]
    fn an_unreadable_header_on_delete_warns_of_orphans_by_key_name() {
        let (backend, _, _) = stored_chunked_gcp();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_gets_of("provider:gcp");
        let (header, warning) = store.header_for_delete("gcp");
        assert!(header.is_none());
        let warning = warning.expect("an unreadable header is reported");
        assert!(warning.contains("provider:gcp"), "{warning}");
        assert!(warning.contains("orphan"), "{warning}");
        // Key names only: never the backend's error text.
        assert!(!warning.contains("injected failure"), "{warning}");

        let malformed = MemoryBackend::new();
        malformed.insert_raw("provider:gcp", "fleetdeck-chunked:v1:zz:x:y");
        let (header, warning) = KeyringStore::with_backend(malformed).header_for_delete("gcp");
        assert!(header.is_none() && warning.is_some());
    }

    #[test]
    fn a_readable_header_on_delete_warns_of_nothing() {
        let (chunked, _, count) = stored_chunked_gcp();
        let (header, warning) = KeyringStore::with_backend(chunked).header_for_delete("gcp");
        assert_eq!(header.map(|h| h.count), Some(count));
        assert!(warning.is_none());

        let legacy = MemoryBackend::new();
        legacy.insert_raw("provider:gcp", "{\"token\":\"x\"}");
        let (header, warning) = KeyringStore::with_backend(legacy).header_for_delete("gcp");
        assert!(header.is_none() && warning.is_none());
        let (header, warning) =
            KeyringStore::with_backend(MemoryBackend::new()).header_for_delete("gcp");
        assert!(header.is_none() && warning.is_none());
    }

    #[test]
    fn a_failed_chunk_delete_still_removes_the_credential() {
        // Deleting one chunk fails partway: the header is already gone, so the
        // account reads as unconfigured and the delete succeeds; the rest of the
        // chunks are still removed and the failed one is an orphan.
        let (backend, generation, count) = stored_chunked_gcp();
        let chunks = chunk_keys("gcp", &generation, count);
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_nth_delete(3);
        store
            .delete_provider("gcp")
            .expect("the header is gone, so the delete succeeded");
        assert_eq!(backend.raw("provider:gcp"), None);
        assert_eq!(backend.keys().len(), 1, "{:?}", backend.keys());
        assert!(chunks.contains(&backend.keys()[0]));
        let fresh = KeyringStore::with_backend(backend);
        assert!(fresh.get_provider("gcp").unwrap().is_none());
        let status = fresh
            .list_status(false)
            .into_iter()
            .find(|s| s.account == "gcp")
            .unwrap();
        assert!(!status.configured);
    }

    #[test]
    fn a_failed_header_delete_keeps_the_credential_readable() {
        let (backend, _, _) = stored_chunked_gcp();
        let before = backend.keys();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_nth_delete(1);
        assert!(store.delete_provider("gcp").is_err());
        assert_eq!(backend.keys(), before);
        let read = KeyringStore::with_backend(backend)
            .get_provider("gcp")
            .unwrap()
            .unwrap();
        assert_eq!(json_of(&read), json_of(&sa_with_project().creds));
    }

    #[test]
    fn delete_removes_the_header_and_every_chunk() {
        let (backend, _, _) = stored_chunked_gcp();
        assert!(backend.keys().len() > 1);
        let store = KeyringStore::with_backend(backend.clone());
        store.delete_provider("gcp").unwrap();
        assert!(backend.keys().is_empty(), "left {:?}", backend.keys());
        assert!(store.get_provider("gcp").unwrap().is_none());
        // Deleting again is fine.
        store.delete_provider("gcp").unwrap();
    }

    fn gcp_status(store: &KeyringStore, force: bool) -> CredentialStatus {
        store
            .list_status(force)
            .into_iter()
            .find(|s| s.account == "gcp")
            .unwrap()
    }

    #[test]
    fn a_failed_read_is_cached_so_it_does_not_prompt_again() {
        let (backend, _, _) = stored_chunked_gcp();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_gets_of("provider:gcp");
        assert!(store.get_provider("gcp").is_err());
        let gets = backend.get_calls();
        // A denied prompt is not asked again by reads, nor by unforced status.
        let err = store.get_provider("gcp").unwrap_err();
        assert!(matches!(err, KeyringError::Unavailable(_)), "{err}");
        assert!(!gcp_status(&store, false).configured);
        assert_eq!(
            backend.get_calls() - gets,
            5,
            "only the other five accounts were read"
        );
        let gets = backend.get_calls();
        assert!(!gcp_status(&store, false).configured);
        assert_eq!(backend.get_calls(), gets, "every account is cached now");
    }

    /// A store whose clock the test moves.
    fn store_with_clock(backend: Arc<MemoryBackend>) -> (KeyringStore, Arc<Mutex<Instant>>) {
        let now = Arc::new(Mutex::new(Instant::now()));
        let clock = now.clone();
        let store = KeyringStore::with_backend(backend)
            .with_clock(Arc::new(move || *clock.lock().unwrap()));
        (store, now)
    }

    #[test]
    fn a_cached_failure_expires_after_a_minute_for_unforced_reads() {
        let (backend, _, _) = stored_chunked_gcp();
        let (store, now) = store_with_clock(backend.clone());
        backend.fail_gets_of("provider:gcp");
        assert!(store.get_provider("gcp").is_err());
        let gets = backend.get_calls();
        *now.lock().unwrap() += Duration::from_secs(59);
        assert!(matches!(
            store.get_provider("gcp"),
            Err(KeyringError::Unavailable(_))
        ));
        assert_eq!(backend.get_calls(), gets, "still cached at 59 s");
        // At 60 s the keyring is asked again; a fresh failure re-caches.
        *now.lock().unwrap() += Duration::from_secs(1);
        assert!(store.get_provider("gcp").is_err());
        assert_eq!(backend.get_calls(), gets + 1);
        *now.lock().unwrap() += Duration::from_secs(30);
        assert!(store.get_provider("gcp").is_err());
        assert_eq!(backend.get_calls(), gets + 1, "the new failure is cached");
        // Available again: picked up within a minute, by any unforced read.
        backend.allow_gets_of("provider:gcp");
        *now.lock().unwrap() += Duration::from_secs(30);
        assert!(store.get_provider("gcp").unwrap().is_some());
    }

    #[test]
    fn present_and_absent_entries_do_not_expire() {
        let (backend, _, _) = stored_chunked_gcp();
        let (store, now) = store_with_clock(backend.clone());
        assert!(store.get_provider("gcp").unwrap().is_some());
        assert!(store.get_provider("aws").unwrap().is_none());
        let gets = backend.get_calls();
        *now.lock().unwrap() += Duration::from_secs(3600);
        assert!(store.get_provider("gcp").unwrap().is_some());
        assert!(store.get_provider("aws").unwrap().is_none());
        assert_eq!(backend.get_calls(), gets);
    }

    #[test]
    fn concurrent_unforced_reads_ask_the_keyring_once() {
        let backend = MemoryBackend::new();
        backend.slow_gets(Duration::from_millis(100));
        let store = KeyringStore::with_backend(backend.clone());
        let barrier = Arc::new(std::sync::Barrier::new(2));
        let readers: Vec<_> = (0..2)
            .map(|_| {
                let (store, barrier) = (store.clone(), barrier.clone());
                std::thread::spawn(move || {
                    barrier.wait();
                    store.get_provider("gcp").unwrap()
                })
            })
            .collect();
        for r in readers {
            assert!(r.join().unwrap().is_none());
        }
        assert_eq!(
            backend.get_calls(),
            1,
            "the second read used the first's result"
        );
    }

    #[test]
    fn a_forced_read_arriving_during_another_uses_its_result() {
        let backend = MemoryBackend::new();
        backend.slow_gets(Duration::from_millis(50));
        let store = KeyringStore::with_backend(backend.clone());
        let first = {
            let store = store.clone();
            std::thread::spawn(move || store.list_status(true))
        };
        // Arrives while the first (6 accounts x 50 ms) is in progress.
        std::thread::sleep(Duration::from_millis(80));
        let second = store.list_status(true);
        let first = first.join().unwrap();
        assert_eq!(backend.get_calls(), 6, "one full read, not two");
        assert_eq!(second.len(), first.len());
        // A forced read after it has finished reads again.
        store.list_status(true);
        assert_eq!(backend.get_calls(), 12);
    }

    /// Runs `write` while forced read A is paused just after reading hetzner,
    /// then starts forced read B (which waits for A) and lets A finish.
    /// Returns (A's result, B's result).
    fn forced_reads_around(
        store: KeyringStore,
        write: impl FnOnce(&KeyringStore),
    ) -> (Vec<CredentialStatus>, Vec<CredentialStatus>) {
        use std::sync::mpsc::channel;
        let (read_tx, read_rx) = channel::<()>();
        let (go_tx, go_rx) = channel::<()>();
        let (arrived_tx, arrived_rx) = channel::<()>();
        let (read_tx, go_rx, arrived_tx) = (
            Mutex::new(read_tx),
            Mutex::new(go_rx),
            Mutex::new(arrived_tx),
        );
        let store = store.with_forced_hook(Arc::new(move |account: &str| {
            if account == FORCED_ARRIVED {
                arrived_tx.lock().unwrap().send(()).unwrap();
            } else if account == "hetzner" {
                read_tx.lock().unwrap().send(()).unwrap();
                go_rx.lock().unwrap().recv().unwrap();
            }
        }));
        let a = {
            let store = store.clone();
            std::thread::spawn(move || store.list_status(true))
        };
        arrived_rx.recv().unwrap();
        read_rx.recv().unwrap();
        // A has read hetzner and is still in progress: the write lands now.
        write(&store);
        let b = {
            let store = store.clone();
            std::thread::spawn(move || store.list_status(true))
        };
        // B has recorded what it saw on arrival while A is still paused, so B
        // waits for A and the reuse check really runs.
        arrived_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("B arrived while A was in progress");
        std::thread::sleep(Duration::from_millis(50));
        assert!(!a.is_finished(), "A is still paused");
        assert!(!b.is_finished(), "B is waiting for A");
        go_tx.send(()).unwrap();
        // B's own read (if it does one) passes the hook too.
        let _ = read_rx.recv_timeout(Duration::from_secs(5));
        let _ = go_tx.send(());
        (a.join().unwrap(), b.join().unwrap())
    }

    fn configured(statuses: &[CredentialStatus], account: &str) -> bool {
        statuses
            .iter()
            .any(|s| s.account == account && s.configured)
    }

    fn hetzner_token() -> ProviderCredentials {
        ProviderCredentials::Token {
            token: "hetzner-token".to_string(),
        }
    }

    #[test]
    fn a_forced_read_after_a_save_mid_read_does_its_own_read() {
        let store = KeyringStore::with_backend(MemoryBackend::new());
        let (a, b) = forced_reads_around(store, |store| {
            store.set_provider("hetzner", hetzner_token()).unwrap();
        });
        assert!(!configured(&a, "hetzner"), "A read hetzner before the save");
        assert!(configured(&b, "hetzner"), "B shows the saved key");
    }

    #[test]
    fn a_forced_read_after_a_remove_mid_read_does_its_own_read() {
        let store = KeyringStore::with_backend(MemoryBackend::new());
        store.set_provider("hetzner", hetzner_token()).unwrap();
        let (a, b) = forced_reads_around(store, |store| {
            store.delete_provider("hetzner").unwrap();
        });
        assert!(
            configured(&a, "hetzner"),
            "A read hetzner before the remove"
        );
        assert!(!configured(&b, "hetzner"), "B shows the key removed");
    }

    #[test]
    fn a_forced_status_read_bypasses_and_replaces_the_cache() {
        let (backend, _, _) = stored_chunked_gcp();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_gets_of("provider:gcp");
        assert!(!gcp_status(&store, false).configured);
        // Still failing: forcing asks again and stays unavailable.
        let gets = backend.get_calls();
        assert!(!gcp_status(&store, true).configured);
        assert!(backend.get_calls() > gets);
        assert!(store.get_provider("gcp").is_err());
        // Unlocked: forcing reads it and the cache now serves it.
        backend.allow_gets_of("provider:gcp");
        assert!(
            !gcp_status(&store, false).configured,
            "unforced: still cached"
        );
        assert!(gcp_status(&store, true).configured);
        let gets = backend.get_calls();
        assert!(store.get_provider("gcp").unwrap().is_some());
        assert_eq!(backend.get_calls(), gets);
    }

    #[test]
    fn save_and_remove_clear_a_cached_failure() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_gets_of("provider:gcp");
        assert!(store.get_provider("gcp").is_err());
        backend.allow_gets_of("provider:gcp");
        store.set_provider("gcp", sa_with_project().creds).unwrap();
        assert!(store.get_provider("gcp").unwrap().is_some());

        backend.fail_gets_of("provider:gcp");
        let fresh = KeyringStore::with_backend(backend.clone());
        assert!(fresh.get_provider("gcp").is_err());
        backend.allow_gets_of("provider:gcp");
        fresh.delete_provider("gcp").unwrap();
        assert!(fresh.get_provider("gcp").unwrap().is_none());
    }

    #[test]
    fn a_failed_save_clears_the_cached_value() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        backend.fail_gets_of("provider:gcp");
        assert!(store.get_provider("gcp").is_err());
        backend.allow_gets_of("provider:gcp");
        backend.fail_nth_set(1);
        let small = ProviderCredentials::Token {
            token: "small-token".to_string(),
        };
        assert!(store.set_provider("gcp", small).is_err());
        // The failure isn't served from cache any more: the next read asks.
        let gets = backend.get_calls();
        assert!(store.get_provider("gcp").unwrap().is_none());
        assert!(backend.get_calls() > gets);
    }

    #[test]
    fn the_session_cache_serves_reads_without_the_backend() {
        let backend = MemoryBackend::new();
        let store = KeyringStore::with_backend(backend.clone());
        let sa = sa_with_project();
        store.set_provider("gcp", sa.creds.clone()).unwrap();
        for key in backend.keys() {
            backend.remove_raw(&key);
        }
        let cached = store.get_provider("gcp").unwrap().unwrap();
        assert_eq!(json_of(&cached), json_of(&sa.creds));

        // A first read populates the cache too.
        let (backend, _, _) = stored_chunked_gcp();
        let reader = KeyringStore::with_backend(backend.clone());
        reader.get_provider("gcp").unwrap().unwrap();
        for key in backend.keys() {
            backend.remove_raw(&key);
        }
        assert!(reader.get_provider("gcp").unwrap().is_some());

        // Delete caches the absence.
        reader.delete_provider("gcp").unwrap();
        backend.insert_raw("provider:gcp", &serde_json::to_string(&sa.creds).unwrap());
        assert!(reader.get_provider("gcp").unwrap().is_none());
    }

    /// Service name for tests against the real OS keyring, so running them can never
    /// touch the owner's `dev.fleetdeck.app` credentials.
    const OS_TEST_SERVICE: &str = "dev.fleetdeck.app.test";

    /// Saves, reads back, fingerprints and deletes every credential shape in the real
    /// OS keyring. Run with
    /// `cargo test --manifest-path src-tauri/Cargo.toml keyring_os_roundtrip -- --ignored`.
    #[test]
    #[ignore = "uses the real OS keyring (service dev.fleetdeck.app.test)"]
    fn keyring_os_roundtrip_all_credentials() {
        assert_ne!(OS_TEST_SERVICE, KEYRING_SERVICE);
        let backend: Arc<OsBackend> = Arc::new(OsBackend::new(OS_TEST_SERVICE));
        for f in all_fixtures() {
            let header_key = format!("provider:{}", f.account);
            // Leftovers from an interrupted run.
            KeyringStore::with_backend(backend.clone())
                .delete_provider(f.account)
                .unwrap_or_else(|e| panic!("{}: cleanup failed: {e}", f.label));

            let status = KeyringStore::with_backend(backend.clone())
                .set_provider(f.account, f.creds.clone())
                .unwrap_or_else(|e| panic!("{}: save failed: {e}", f.label));
            assert_eq!(
                status.fingerprint.as_deref(),
                Some(f.fingerprint.as_str()),
                "{}",
                f.label
            );

            // A fresh store bypasses the session cache.
            let read = KeyringStore::with_backend(backend.clone())
                .get_provider(f.account)
                .unwrap_or_else(|e| panic!("{}: read failed: {e}", f.label))
                .unwrap_or_else(|| panic!("{}: not found after save", f.label));
            assert_eq!(json_of(&read), json_of(&f.creds), "{}", f.label);
            assert_eq!(read.fingerprint(), f.fingerprint, "{}", f.label);

            let header = backend.get(&header_key).unwrap().unwrap();
            let json = serde_json::to_string(&f.creds).unwrap();
            let chunks = if utf16_len(&json) > 1000 {
                let (generation, count, _) = parse_header(&header);
                chunk_keys(f.account, &generation, count)
            } else {
                assert_eq!(header, json, "{}", f.label);
                Vec::new()
            };

            KeyringStore::with_backend(backend.clone())
                .delete_provider(f.account)
                .unwrap_or_else(|e| panic!("{}: delete failed: {e}", f.label));
            assert!(
                KeyringStore::with_backend(backend.clone())
                    .get_provider(f.account)
                    .unwrap()
                    .is_none(),
                "{}: still readable after delete",
                f.label
            );
            assert_eq!(backend.get(&header_key).unwrap(), None, "{}", f.label);
            for key in chunks {
                assert_eq!(backend.get(&key).unwrap(), None, "{}: {key} left", f.label);
            }
        }
    }
}
