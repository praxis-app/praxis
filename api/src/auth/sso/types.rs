use serde::{Deserialize, Serialize};

use crate::{auth::types::SessionResponse, users::UserRecord};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SsoStatusResponse {
    pub(super) enabled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StartSsoResponse {
    pub(super) authorization_url: String,
    pub(super) flow_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CompleteSsoRequest {
    pub(super) code: String,
    pub(super) state: String,
    pub(super) flow_token: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CompleteSsoResponse {
    #[serde(flatten)]
    pub(super) session: SessionResponse,
    pub(super) is_new_user: bool,
    pub(super) suggested_name: Option<String>,
}

pub(super) struct SsoLogin {
    pub(super) user: UserRecord,
    pub(super) is_new_user: bool,
    /// The provider's username, for a new user to confirm or change
    pub(super) suggested_name: Option<String>,
}

/// What the browser holds while its user is at the provider. These claims have
/// no `sub` and access tokens have no `state`, so neither passes as the other
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct FlowClaims {
    pub(super) state: String,
    pub(super) nonce: String,
    pub(super) pkce_verifier: String,
    pub(super) exp: u64,
}
