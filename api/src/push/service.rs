use axum::http::StatusCode;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use entity::{
    enums::NotificationKind, notifications, push_subscriptions, servers, users,
};
use reqwest::Url;
use sea_orm::{
    prelude::Uuid,
    sea_query::{Expr, OnConflict},
    ActiveValue::Set,
    ColumnTrait, DatabaseConnection, EntityTrait, PaginatorTrait, QueryFilter,
    QuerySelect, TransactionTrait,
};
use std::{collections::HashMap, future::Future, time::Duration};
use tokio::{sync::Semaphore, task::JoinSet};
use web_push_native::{p256::PublicKey, Auth, WebPushBuilder};

use super::{
    config::{push_config, PushConfig},
    types::{CreateSubscriptionRequest, NotificationPush, PushPayload},
};
use crate::common::{ApiError, AppResult};

const MAX_ENDPOINT_LENGTH: usize = 2048;
const AUTH_SECRET_LENGTH: usize = 16;
const PUSH_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_DEVICES: u64 = 5;
const MAX_PENDING_RECIPIENTS: usize = 256;
const BATCH_SIZE: usize = 32;
const MAX_CONCURRENT_DELIVERIES: usize = 16;
const PUSH_SERVICE_HOSTS: &[&str] =
    &["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_SERVICE_HOST_SUFFIXES: &[&str] =
    &[".push.apple.com", ".notify.windows.com"];

static RECIPIENT_SLOTS: Semaphore =
    Semaphore::const_new(MAX_PENDING_RECIPIENTS);
static DELIVERY_PERMITS: Semaphore =
    Semaphore::const_new(MAX_CONCURRENT_DELIVERIES);

pub(super) fn public_key() -> Option<String> {
    push_config().map(|config| config.public_key.clone())
}

pub(super) async fn upsert_subscription(
    database: &DatabaseConnection,
    user_id: Uuid,
    request: CreateSubscriptionRequest,
) -> AppResult<()> {
    if push_config().is_none() {
        return Err(ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Push notifications are disabled.",
        ));
    }
    let endpoint = validate_endpoint(&request.endpoint)?;
    decode_keys(&request.keys.p256dh, &request.keys.auth).ok_or_else(|| {
        tracing::warn!(reason = "invalid_keys", "push subscription rejected");
        bad_request("Invalid push subscription keys.")
    })?;

    let transaction = database.begin().await.map_err(internal_error)?;
    let eligible = users::Entity::find_by_id(user_id)
        .filter(users::Column::Anonymous.eq(false))
        .filter(users::Column::Locked.eq(false))
        .filter(users::Column::DeletedAt.is_null())
        .lock_exclusive()
        .one(&transaction)
        .await
        .map_err(internal_error)?;
    if eligible.is_none() {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Forbidden."));
    }
    let devices = push_subscriptions::Entity::find()
        .filter(push_subscriptions::Column::UserId.eq(user_id));
    let device_count = devices
        .clone()
        .count(&transaction)
        .await
        .map_err(internal_error)?;
    if device_count >= MAX_DEVICES
        && devices
            .filter(push_subscriptions::Column::Endpoint.eq(&request.endpoint))
            .lock_exclusive()
            .one(&transaction)
            .await
            .map_err(internal_error)?
            .is_none()
    {
        tracing::warn!(reason = "device_limit", "push subscription rejected");
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "Push subscription limit reached. Disable notifications on another device first.",
        ));
    }

    let now = Utc::now().fixed_offset();
    let subscription = push_subscriptions::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(user_id),
        endpoint: Set(request.endpoint),
        p256dh: Set(request.keys.p256dh),
        auth: Set(request.keys.auth),
        created_at: Set(now),
        updated_at: Set(now),
    };

    let rows_written = push_subscriptions::Entity::insert(subscription)
        .on_conflict(
            OnConflict::column(push_subscriptions::Column::Endpoint)
                .update_columns([
                    push_subscriptions::Column::UserId,
                    push_subscriptions::Column::P256dh,
                    push_subscriptions::Column::Auth,
                    push_subscriptions::Column::UpdatedAt,
                ])
                .action_and_where(Expr::cust(
                    "push_subscriptions.user_id = excluded.user_id \
                     OR (push_subscriptions.p256dh = excluded.p256dh \
                     AND push_subscriptions.auth = excluded.auth)",
                ))
                .to_owned(),
        )
        .exec_without_returning(&transaction)
        .await
        .map_err(internal_error)?;

    if rows_written == 0 {
        tracing::warn!(
            reason = "ownership_conflict",
            "push subscription rejected"
        );
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "Push subscription is registered to another account.",
        ));
    }

    transaction.commit().await.map_err(internal_error)?;
    tracing::info!(provider = endpoint.domain(), "push subscription saved");
    Ok(())
}

pub(super) async fn owns_subscription(
    database: &DatabaseConnection,
    user_id: Uuid,
    request: CreateSubscriptionRequest,
) -> AppResult<bool> {
    validate_endpoint(&request.endpoint)?;
    let subscribed = push_subscriptions::Entity::find()
        .filter(push_subscriptions::Column::UserId.eq(user_id))
        .filter(push_subscriptions::Column::Endpoint.eq(request.endpoint))
        .filter(push_subscriptions::Column::P256dh.eq(request.keys.p256dh))
        .filter(push_subscriptions::Column::Auth.eq(request.keys.auth))
        .one(database)
        .await
        .map_err(internal_error)?
        .is_some();
    tracing::debug!(subscribed, "push subscription ownership checked");
    Ok(subscribed)
}

pub(super) async fn delete_subscription(
    database: &DatabaseConnection,
    user_id: Uuid,
    endpoint: &str,
) -> AppResult<()> {
    let result = push_subscriptions::Entity::delete_many()
        .filter(push_subscriptions::Column::UserId.eq(user_id))
        .filter(push_subscriptions::Column::Endpoint.eq(endpoint))
        .exec(database)
        .await
        .map_err(internal_error)?;

    tracing::info!(
        removed = result.rows_affected > 0,
        "push subscription deletion completed"
    );
    Ok(())
}

pub(crate) fn send_notification_pushes(
    database: &DatabaseConnection,
    pushes: impl ExactSizeIterator<Item = NotificationPush>,
) {
    let Some(config) = push_config() else {
        return;
    };
    let skipped = enqueue(&RECIPIENT_SLOTS, pushes, |batch| {
        let database = database.clone();
        async move {
            let sender = |subscription, body| {
                let database = database.clone();
                async move { send(config, &database, &subscription, body).await }
            };
            if let Err(error) = deliver(&database, &batch, sender).await {
                tracing::warn!(%error, "failed to prepare push notifications");
            }
        }
    });
    if skipped > 0 {
        tracing::warn!(skipped, "push queue full");
    }
}

fn enqueue<T: Send + 'static, Fut: Future<Output = ()> + Send + 'static>(
    slots: &'static Semaphore,
    mut items: impl ExactSizeIterator<Item = T>,
    process: impl Fn(Vec<T>) -> Fut,
) -> usize {
    while items.len() > 0 {
        let size = items.len().min(BATCH_SIZE).min(slots.available_permits());
        if size == 0 {
            break;
        }
        let Ok(permits) = slots.try_acquire_many(size as u32) else {
            continue;
        };
        let work = process(items.by_ref().take(size).collect());
        tokio::spawn(async move {
            work.await;
            drop(permits);
        });
    }
    items.len()
}

async fn deliver<F, Fut>(
    database: &DatabaseConnection,
    pushes: &[NotificationPush],
    sender: F,
) -> Result<(), sea_orm::DbErr>
where
    F: Fn(push_subscriptions::Model, Vec<u8>) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let recipient_ids: Vec<Uuid> = pushes
        .iter()
        .map(|push| push.notification.recipient_user_id)
        .collect();
    let subscriptions = push_subscriptions::Entity::find()
        .inner_join(users::Entity)
        .filter(users::Column::Locked.eq(false))
        .filter(users::Column::DeletedAt.is_null())
        .filter(users::Column::Anonymous.eq(false))
        .filter(push_subscriptions::Column::UserId.is_in(recipient_ids))
        .limit(MAX_DEVICES * pushes.len() as u64)
        .all(database)
        .await?;
    if subscriptions.is_empty() {
        return Ok(());
    }
    let mut subscriptions_by_user: HashMap<
        Uuid,
        Vec<push_subscriptions::Model>,
    > = HashMap::new();
    for subscription in subscriptions {
        subscriptions_by_user
            .entry(subscription.user_id)
            .or_default()
            .push(subscription);
    }

    let server_ids: Vec<Uuid> = pushes
        .iter()
        .map(|push| push.notification.server_id)
        .collect();
    let server_slugs: HashMap<Uuid, String> = servers::Entity::find()
        .filter(servers::Column::Id.is_in(server_ids))
        .all(database)
        .await?
        .into_iter()
        .map(|server| (server.id, server.slug))
        .collect();

    let mut tasks = JoinSet::new();
    for push in pushes {
        let notification = &push.notification;
        let Some(recipient_subscriptions) =
            subscriptions_by_user.get(&notification.recipient_user_id)
        else {
            continue;
        };
        let payload = build_payload(
            notification,
            push.server_path.as_deref(),
            server_slugs.get(&notification.server_id),
        );
        let Ok(body) = serde_json::to_vec(&payload) else {
            continue;
        };
        for subscription in recipient_subscriptions {
            spawn_delivery(
                &DELIVERY_PERMITS,
                &mut tasks,
                &sender,
                subscription,
                &body,
            )
            .await;
        }
    }

    while tasks.join_next().await.is_some() {}
    Ok(())
}

async fn spawn_delivery<F, Fut>(
    permits: &'static Semaphore,
    tasks: &mut JoinSet<()>,
    send: &F,
    subscription: &push_subscriptions::Model,
    body: &[u8],
) where
    F: Fn(push_subscriptions::Model, Vec<u8>) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let Ok(permit) = permits.acquire().await else {
        return;
    };
    while tasks.try_join_next().is_some() {}
    let delivery = send(subscription.clone(), body.to_vec());
    tasks.spawn(async move {
        delivery.await;
        drop(permit);
    });
}

#[tracing::instrument(name = "send_push", skip_all, fields(subscription_id = %subscription.id, user_id = %subscription.user_id))]
async fn send(
    config: &PushConfig,
    database: &DatabaseConnection,
    subscription: &push_subscriptions::Model,
    body: Vec<u8>,
) {
    let Some((public_key, auth)) =
        decode_keys(&subscription.p256dh, &subscription.auth)
    else {
        tracing::warn!(reason = "invalid_keys", "push delivery skipped");
        return;
    };
    if push_service_url(&subscription.endpoint).is_none() {
        tracing::warn!(
            reason = "unsupported_endpoint",
            "push delivery skipped"
        );
        return;
    }
    let Ok(endpoint) = subscription.endpoint.parse() else {
        tracing::warn!(reason = "invalid_uri", "push delivery skipped");
        return;
    };

    let Ok(request) = WebPushBuilder::new(endpoint, public_key, auth)
        .with_valid_duration(PUSH_TTL)
        .with_vapid(&config.key_pair, &config.subject)
        .build(body)
    else {
        tracing::warn!(reason = "build_failed", "failed to build push request");
        return;
    };
    let Ok(request) = reqwest::Request::try_from(request) else {
        tracing::warn!(
            reason = "conversion_failed",
            "failed to build push request"
        );
        return;
    };

    let response = match config.client.execute(request).await {
        Ok(response) => response,
        Err(error) => {
            tracing::warn!(error = %error.without_url(), "failed to send push notification");
            return;
        }
    };
    let status = response.status();
    if status.is_success() {
        tracing::debug!(status = status.as_u16(), "push accepted by provider");
    } else if matches!(status, StatusCode::NOT_FOUND | StatusCode::GONE) {
        match push_subscriptions::Entity::delete_by_id(subscription.id)
            .exec(database)
            .await
        {
            Ok(result) => tracing::debug!(
                status = status.as_u16(),
                removed = result.rows_affected > 0,
                "expired push subscription cleanup completed"
            ),
            Err(error) => {
                tracing::warn!(status = status.as_u16(), %error, "failed to remove expired push subscription")
            }
        }
    } else {
        tracing::warn!(status = status.as_u16(), "push rejected by provider");
    }
}

fn build_payload(
    notification: &notifications::Model,
    server_path: Option<&str>,
    server_slug: Option<&String>,
) -> PushPayload {
    let path = match (server_slug, server_path) {
        _ if is_server_exit(notification.kind) => "/".to_string(),
        (Some(slug), Some(server_path)) => format!("/s/{slug}{server_path}"),
        (Some(slug), None) => format!("/s/{slug}"),
        (None, _) => "/".to_string(),
    };

    PushPayload {
        title: "Praxis",
        body: notification_body(notification.kind),
        path,
        tag: format!(
            "{}-{}",
            notification.id,
            notification.created_at.timestamp_micros()
        ),
    }
}

fn is_server_exit(kind: NotificationKind) -> bool {
    matches!(
        kind,
        NotificationKind::MemberRemoved | NotificationKind::MemberBanned
    )
}

fn notification_body(kind: NotificationKind) -> &'static str {
    match kind {
        NotificationKind::NewMessage => "New messages",
        NotificationKind::NewProposal => "A new proposal needs your attention",
        NotificationKind::MessageReply | NotificationKind::ForumReply => {
            "Someone replied to you"
        }
        NotificationKind::ProposalVote => "Someone voted on your proposal",
        NotificationKind::ProposalRatified => "A proposal was ratified",
        NotificationKind::ProposalClosed => "A proposal was closed",
        NotificationKind::ServerRoleGranted => "You were granted a new role",
        NotificationKind::EventCreated => "A new event was scheduled",
        _ => "You have a new notification",
    }
}

fn validate_endpoint(endpoint: &str) -> AppResult<Url> {
    push_service_url(endpoint).ok_or_else(|| {
        tracing::warn!(
            reason = "invalid_endpoint",
            "push subscription rejected"
        );
        bad_request("Invalid push subscription endpoint.")
    })
}

fn push_service_url(endpoint: &str) -> Option<Url> {
    if endpoint.len() > MAX_ENDPOINT_LENGTH {
        return None;
    }
    Url::parse(endpoint).ok().filter(|url| {
        url.scheme() == "https"
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.domain().is_some_and(is_push_service_host)
    })
}

fn is_push_service_host(host: &str) -> bool {
    PUSH_SERVICE_HOSTS.contains(&host)
        || PUSH_SERVICE_HOST_SUFFIXES
            .iter()
            .any(|suffix| host.ends_with(suffix))
}

fn decode_keys(p256dh: &str, auth: &str) -> Option<(PublicKey, Auth)> {
    let public_key = URL_SAFE_NO_PAD
        .decode(p256dh)
        .ok()
        .and_then(|bytes| PublicKey::from_sec1_bytes(&bytes).ok())?;
    let auth = URL_SAFE_NO_PAD
        .decode(auth)
        .ok()
        .filter(|bytes| bytes.len() == AUTH_SECRET_LENGTH)?;

    Some((public_key, Auth::clone_from_slice(&auth)))
}

fn bad_request(message: &str) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, message)
}

fn internal_error(error: impl std::fmt::Display) -> ApiError {
    tracing::error!(%error, "push request failed");
    ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error.")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::sync::Notify;

    use crate::push::support;

    #[tokio::test]
    async fn stalled_deliveries_bound_admission_and_concurrency() {
        static ACTIVE: Semaphore =
            Semaphore::const_new(MAX_CONCURRENT_DELIVERIES);
        static SLOTS: Semaphore = Semaphore::const_new(MAX_PENDING_RECIPIENTS);
        let (started, mut received) = tokio::sync::mpsc::unbounded_channel();
        let gate = Arc::new(Semaphore::new(0));
        let sender = |batch: Vec<usize>| {
            let gate = gate.clone();
            let started = started.clone();
            async move {
                let send = |_, _| {
                    let gate = gate.clone();
                    let started = started.clone();
                    async move {
                        started.send(()).unwrap();
                        gate.acquire().await.unwrap().forget();
                    }
                };
                let mut tasks = JoinSet::new();
                for _ in batch {
                    spawn_delivery(
                        &ACTIVE,
                        &mut tasks,
                        &send,
                        &subscription_for(Uuid::new_v4()),
                        &[],
                    )
                    .await;
                }
                while tasks.join_next().await.is_some() {}
            }
        };
        assert_eq!(enqueue(&SLOTS, 0..MAX_PENDING_RECIPIENTS + 5, sender), 5);
        let overflow =
            (0..50).map(|_| panic!("overflow should not be materialized"));
        assert_eq!(enqueue(&SLOTS, overflow, sender), 50);
        tokio::time::timeout(Duration::from_secs(3), async {
            for _ in 0..MAX_CONCURRENT_DELIVERIES {
                received.recv().await.unwrap();
            }
            assert_eq!(ACTIVE.available_permits(), 0);
            assert!(received.is_empty());
            gate.add_permits(MAX_PENDING_RECIPIENTS);
            let _all = SLOTS
                .acquire_many(MAX_PENDING_RECIPIENTS as u32)
                .await
                .unwrap();
            assert_eq!(
                received.len(),
                MAX_PENDING_RECIPIENTS - MAX_CONCURRENT_DELIVERIES
            );
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn suspended_subscriber_is_excluded_at_delivery() {
        use sea_orm::IntoActiveModel;

        let app = support::TestApp::new().await;
        let database = app.database();
        let active = Uuid::new_v4();
        let suspended = Uuid::new_v4();
        let mut pushes = Vec::new();
        for id in [active, suspended] {
            let now = Utc::now().fixed_offset();
            users::Entity::insert(users::ActiveModel {
                id: Set(id),
                name: Set(id.simple().to_string()[..12].to_owned()),
                anonymous: Set(false),
                locked: Set(false),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            })
            .exec(database)
            .await
            .unwrap();
            let mut subscription = subscription_for(id);
            subscription.endpoint.push_str(&id.to_string());
            push_subscriptions::Entity::insert(
                subscription.into_active_model(),
            )
            .exec(database)
            .await
            .unwrap();
            let mut notification = new_message(Uuid::new_v4(), Utc::now());
            notification.recipient_user_id = id;
            pushes.push(NotificationPush {
                notification,
                server_path: None,
            });
        }
        users::Entity::update(users::ActiveModel {
            id: Set(suspended),
            locked: Set(true),
            ..Default::default()
        })
        .exec(database)
        .await
        .unwrap();

        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        deliver(database, &pushes, move |subscription, _| {
            let tx = tx.clone();
            async move { tx.send(subscription.user_id).unwrap() }
        })
        .await
        .unwrap();
        let mut sent = Vec::new();
        while let Some(id) = rx.recv().await {
            sent.push(id);
        }
        assert_eq!(sent, vec![active]);
    }

    #[test]
    fn rejects_non_https_endpoints() {
        assert!(validate_endpoint("http://fcm.googleapis.com/fcm/send/abc")
            .is_err());
        assert!(validate_endpoint("not a url").is_err());
    }

    #[test]
    fn accepts_known_push_service_endpoints() {
        for endpoint in [
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/abc",
            "https://web.push.apple.com/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=abc",
            "https://fcm.googleapis.com:443/fcm/send/abc",
        ] {
            assert!(validate_endpoint(endpoint).is_ok(), "{endpoint}");
        }
    }

    #[test]
    fn rejects_endpoints_outside_known_push_services() {
        for endpoint in [
            "https://push.example.com/abc",
            "https://127.0.0.1/abc",
            "https://[::1]/abc",
            "https://localhost/abc",
            "https://fcm.googleapis.com.example.com/abc",
            "https://evilpush.apple.com/abc",
            "https://fcm.googleapis.com:8443/fcm/send/abc",
            "https://user:pass@fcm.googleapis.com/fcm/send/abc",
        ] {
            assert!(validate_endpoint(endpoint).is_err(), "{endpoint}");
        }
    }

    fn new_message(
        id: Uuid,
        created_at: chrono::DateTime<Utc>,
    ) -> notifications::Model {
        notifications::Model {
            id,
            recipient_user_id: Uuid::new_v4(),
            actor_user_id: Some(Uuid::new_v4()),
            server_id: Uuid::new_v4(),
            channel_id: Some(Uuid::new_v4()),
            kind: NotificationKind::NewMessage,
            message_id: Some(Uuid::new_v4()),
            poll_id: None,
            server_role_id: None,
            event_id: None,
            moderation_action_id: None,
            vote_type: None,
            unread_count: Some(1),
            read_at: None,
            created_at: created_at.fixed_offset(),
        }
    }

    #[test]
    fn upserted_notification_gets_a_new_tag_each_time() {
        let id = Uuid::new_v4();
        let first_at = Utc::now();
        let second_at = first_at + chrono::Duration::seconds(5);

        let first = build_payload(&new_message(id, first_at), None, None);
        let second = build_payload(&new_message(id, second_at), None, None);

        assert_ne!(first.tag, second.tag);
    }

    fn subscription_for(user_id: Uuid) -> push_subscriptions::Model {
        let now = Utc::now().fixed_offset();
        push_subscriptions::Model {
            id: Uuid::new_v4(),
            user_id,
            endpoint: "https://fcm.googleapis.com/fcm/send/device".to_owned(),
            p256dh: String::new(),
            auth: String::new(),
            created_at: now,
            updated_at: now,
        }
    }

    #[tokio::test]
    async fn slow_endpoint_does_not_block_other_recipients() {
        let slow = subscription_for(Uuid::new_v4());
        let fast = subscription_for(Uuid::new_v4());
        let slow_id = slow.id;
        let fast_sent = Arc::new(Notify::new());

        let sender = {
            let fast_sent = fast_sent.clone();
            move |subscription: push_subscriptions::Model, _body: Vec<u8>| {
                let fast_sent = fast_sent.clone();
                async move {
                    if subscription.id == slow_id {
                        fast_sent.notified().await;
                    } else {
                        fast_sent.notify_one();
                    }
                }
            }
        };
        let finished = tokio::time::timeout(Duration::from_secs(1), async {
            let mut tasks = JoinSet::new();
            spawn_delivery(&DELIVERY_PERMITS, &mut tasks, &sender, &slow, &[])
                .await;
            spawn_delivery(&DELIVERY_PERMITS, &mut tasks, &sender, &fast, &[])
                .await;
            while tasks.join_next().await.is_some() {}
        })
        .await;

        assert!(
            finished.is_ok(),
            "the fast recipient waited on the slow one"
        );
    }

    #[test]
    fn rejects_malformed_keys() {
        assert!(decode_keys("bad", "bad").is_none());
    }
}
