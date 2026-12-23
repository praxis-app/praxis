use openidconnect::{
    reqwest,
    url::{Host, Url},
    ClientId, ClientSecret, IssuerUrl, RedirectUrl,
};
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
        let issuer_url = IssuerUrl::new(issuer_url)?;

        Ok(Self {
            http_client: create_http_client(&issuer_url)?,
            issuer_url,
            client_id: ClientId::new(setting("OIDC_CLIENT_ID")?),
            client_secret: ClientSecret::new(setting("OIDC_CLIENT_SECRET")?),
            redirect_url: RedirectUrl::new(setting("OIDC_REDIRECT_URL")?)?,
        })
    }
}

/// Requests carry the client secret and login codes, so they need HTTPS.
/// Plain HTTP is only for a local provider during development
fn create_http_client(
    issuer_url: &IssuerUrl,
) -> Result<reqwest::Client, Box<dyn Error>> {
    if !is_https_or_local(issuer_url.url()) {
        return Err("OIDC_ISSUER_URL must use HTTPS".into());
    }

    Ok(reqwest::Client::builder()
        // Applies to the endpoints in the discovery document too
        .https_only(issuer_url.url().scheme() == "https")
        // The provider's endpoints never need a redirect, and following one
        // could reach an internal address
        .redirect(reqwest::redirect::Policy::none())
        .timeout(REQUEST_TIMEOUT)
        .build()?)
}

pub(super) fn is_https_or_local(url: &Url) -> bool {
    url.scheme() == "https"
        || match url.host() {
            Some(Host::Domain(domain)) => {
                domain == "localhost" || domain.ends_with(".localhost")
            }
            Some(Host::Ipv4(address)) => address.is_loopback(),
            Some(Host::Ipv6(address)) => address.is_loopback(),
            None => false,
        }
}

fn setting(name: &str) -> Result<String, String> {
    env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("{name} must be set"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn http_client(issuer: &str) -> Result<reqwest::Client, Box<dyn Error>> {
        create_http_client(&IssuerUrl::new(issuer.to_owned())?)
    }

    #[test]
    fn only_local_issuers_can_use_plain_http() {
        for issuer in [
            "https://id.example.com",
            "http://localhost:8080/realms/praxis",
            "http://sso.localhost",
            "http://127.0.0.1:8080",
            "http://[::1]:8080",
        ] {
            assert!(http_client(issuer).is_ok(), "{issuer}");
        }

        for issuer in [
            "http://id.example.com",
            "http://localhost.example.com",
            "http://notlocalhost",
            "http://192.168.1.10",
        ] {
            assert!(http_client(issuer).is_err(), "{issuer}");
        }
    }

    #[tokio::test]
    async fn https_issuers_cannot_name_plain_http_endpoints() {
        let request = |issuer| {
            http_client(issuer)
                .unwrap()
                .post("http://127.0.0.1:1/token")
                .send()
        };

        let refused = request("https://id.example.com").await.unwrap_err();
        assert!(refused.is_builder());
        let unreachable = request("http://localhost").await.unwrap_err();
        assert!(unreachable.is_connect());
    }
}
