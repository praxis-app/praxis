use openidconnect::{reqwest, ClientId, ClientSecret, IssuerUrl, RedirectUrl};
use std::{env, error::Error, time::Duration};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug)]
pub(in crate::auth) struct SsoConfig {
    pub(super) issuer_url: IssuerUrl,
    pub(super) client_id: ClientId,
    pub(super) client_secret: ClientSecret,
    pub(super) redirect_url: RedirectUrl,
    pub(super) http_client: reqwest::Client,
}

impl SsoConfig {
    /// SSO is off unless an issuer is set. Other settings that are missing or
    /// invalid turn it off with an error in the log, so that password login
    /// keeps working
    pub(in crate::auth) fn from_env() -> Option<Self> {
        let issuer_url = setting("OIDC_ISSUER_URL").ok()?;

        Self::new(issuer_url)
            .inspect_err(|error| {
                tracing::error!("SSO is off, check its settings: {error}")
            })
            .ok()
    }

    fn new(issuer_url: String) -> Result<Self, Box<dyn Error>> {
        Ok(Self {
            issuer_url: IssuerUrl::new(issuer_url)?,
            client_id: ClientId::new(setting("OIDC_CLIENT_ID")?),
            client_secret: ClientSecret::new(setting("OIDC_CLIENT_SECRET")?),
            redirect_url: RedirectUrl::new(setting("OIDC_REDIRECT_URL")?)?,
            http_client: reqwest::Client::builder()
                // The provider's endpoints never need a redirect, and
                // following one could reach an internal address
                .redirect(reqwest::redirect::Policy::none())
                .timeout(REQUEST_TIMEOUT)
                .build()?,
        })
    }
}

fn setting(name: &str) -> Result<String, String> {
    env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("{name} must be set"))
}
