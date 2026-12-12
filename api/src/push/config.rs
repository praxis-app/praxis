use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use std::{env, sync::OnceLock, time::Duration};
use web_push_native::{
    jwt_simple::algorithms::ES256KeyPair,
    p256::{elliptic_curve::sec1::ToEncodedPoint, SecretKey},
};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

static PUSH_CONFIG: OnceLock<PushConfig> = OnceLock::new();

pub(super) struct PushConfig {
    pub(super) key_pair: ES256KeyPair,
    pub(super) public_key: String,
    pub(super) subject: String,
    pub(super) client: reqwest::Client,
}

pub(crate) fn init_from_env() {
    let private_key = env::var("VAPID_PRIVATE_KEY").unwrap_or_default();
    let subject = env::var("VAPID_SUBJECT").unwrap_or_default();

    if private_key.is_empty() || subject.is_empty() {
        tracing::info!(
            "VAPID_PRIVATE_KEY or VAPID_SUBJECT is not set; push notifications are disabled"
        );
        return;
    }

    match PushConfig::new(&private_key, subject) {
        Ok(config) => {
            let _ = PUSH_CONFIG.set(config);
        }
        Err(error) => {
            tracing::error!(%error, "push notifications are disabled");
        }
    }
}

pub(super) fn push_config() -> Option<&'static PushConfig> {
    PUSH_CONFIG.get()
}

impl PushConfig {
    fn new(private_key: &str, subject: String) -> Result<Self, String> {
        if !is_valid_subject(&subject) {
            return Err(
                "invalid VAPID_SUBJECT: expected mailto:<email> or an https:// URL"
                    .to_string(),
            );
        }
        let raw = URL_SAFE_NO_PAD
            .decode(private_key.trim())
            .map_err(|error| format!("invalid VAPID_PRIVATE_KEY: {error}"))?;
        let secret_key = SecretKey::from_slice(&raw)
            .map_err(|error| format!("invalid VAPID_PRIVATE_KEY: {error}"))?;
        let key_pair = ES256KeyPair::from_bytes(&raw)
            .map_err(|error| format!("invalid VAPID_PRIVATE_KEY: {error}"))?;
        let public_key = URL_SAFE_NO_PAD
            .encode(secret_key.public_key().to_encoded_point(false));
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(|error| format!("failed to build push client: {error}"))?;

        Ok(Self {
            key_pair,
            public_key,
            subject,
            client,
        })
    }
}

fn is_valid_subject(subject: &str) -> bool {
    if let Some(address) = subject.strip_prefix("mailto:") {
        return address.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty() && !domain.is_empty()
        });
    }
    reqwest::Url::parse(subject)
        .is_ok_and(|url| url.scheme() == "https" && url.host_str().is_some())
}

#[cfg(test)]
pub(super) fn enable_for_tests() {
    PUSH_CONFIG.get_or_init(|| {
        PushConfig::new(
            &URL_SAFE_NO_PAD.encode([1u8; 32]),
            "mailto:tests@example.org".to_owned(),
        )
        .unwrap()
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_uncompressed_public_key_from_private_key() {
        let config = PushConfig::new(
            "RS0WdYWWo1HajXg3NZR1olzCf31i-ZBGDkFyCs7j1jw",
            "mailto:admin@example.org".to_string(),
        )
        .expect("valid VAPID key");
        let public_key = URL_SAFE_NO_PAD
            .decode(config.public_key)
            .expect("base64url public key");

        assert_eq!(public_key.len(), 65);
        assert_eq!(public_key[0], 0x04);
    }

    const PRIVATE_KEY: &str = "RS0WdYWWo1HajXg3NZR1olzCf31i-ZBGDkFyCs7j1jw";

    #[test]
    fn accepts_mailto_and_https_subjects() {
        for subject in
            ["mailto:admin@example.org", "https://praxis.example.org"]
        {
            assert!(
                PushConfig::new(PRIVATE_KEY, subject.to_string()).is_ok(),
                "{subject}"
            );
        }
    }

    #[test]
    fn rejects_invalid_subjects() {
        for subject in [
            "admin@example.org",
            "mailto:",
            "mailto:admin",
            "http://praxis.example.org",
            "https://",
        ] {
            assert!(
                PushConfig::new(PRIVATE_KEY, subject.to_string()).is_err(),
                "{subject}"
            );
        }
    }

    #[test]
    fn rejects_invalid_private_key() {
        assert!(PushConfig::new("bad", "mailto:a@b.c".to_string()).is_err());
    }
}
