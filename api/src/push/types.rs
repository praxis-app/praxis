use entity::notifications;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PublicKeyResponse {
    pub(super) public_key: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SubscriptionKeys {
    pub(super) p256dh: String,
    pub(super) auth: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CreateSubscriptionRequest {
    pub(super) endpoint: String,
    pub(super) keys: SubscriptionKeys,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct DeleteSubscriptionRequest {
    pub(super) endpoint: String,
}

#[derive(Debug, Serialize)]
pub(super) struct PushPayload {
    pub(super) title: &'static str,
    pub(super) body: &'static str,
    pub(super) path: String,
    pub(super) tag: String,
}

pub(crate) struct NotificationPush {
    pub(crate) notification: notifications::Model,
    pub(crate) server_path: Option<String>,
}

#[derive(Serialize)]
pub(super) struct SubscriptionStatus {
    pub(super) subscribed: bool,
}
