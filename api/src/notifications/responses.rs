use entity::{
    channel_members, channels,
    enums::{ModerationTargetKind, NotificationKind, PollType},
    events, forum_posts, messages, moderation_actions, notifications, polls,
    server_roles, servers, users,
};
use sea_orm::{
    prelude::Uuid, ColumnTrait, DatabaseConnection, EntityTrait, QueryFilter,
};
use std::collections::{HashMap, HashSet};

use super::{
    service::internal_error,
    types::{
        NotificationResponse, NotificationTargetResponse,
        NotificationUserResponse,
    },
};
use crate::{
    common::AppResult, messages::types::serialize_timestamp,
    users as users_service,
};

struct NotificationContext {
    actors: HashMap<Uuid, users::Model>,
    profile_pictures:
        std::collections::BTreeMap<Uuid, users_service::UserImageRef>,
    channels: HashMap<Uuid, channels::Model>,
    readable_channels_by_viewer: HashMap<Uuid, HashSet<Uuid>>,
    messages: HashMap<Uuid, messages::Model>,
    forum_posts_by_root: HashMap<Uuid, Uuid>,
    forum_posts_by_poll: HashMap<Uuid, Uuid>,
    polls: HashMap<Uuid, polls::Model>,
    server_roles: HashMap<Uuid, server_roles::Model>,
    events: HashMap<Uuid, events::Model>,
    moderation_actions: HashMap<Uuid, moderation_actions::Model>,
    forum_posts: HashMap<Uuid, forum_posts::Model>,
    servers: HashMap<Uuid, servers::Model>,
}

pub(super) async fn shape_notifications(
    database: &DatabaseConnection,
    viewer_id: Uuid,
    rows: Vec<notifications::Model>,
) -> AppResult<Vec<NotificationResponse>> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let context =
        get_notification_context(database, &[viewer_id], &rows).await?;

    Ok(rows
        .into_iter()
        .map(|row| shape_notification(row, viewer_id, &context))
        .collect())
}

pub(super) async fn shape_notifications_for_recipients(
    database: &DatabaseConnection,
    rows: Vec<notifications::Model>,
) -> AppResult<Vec<NotificationResponse>> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let viewer_ids = unique(rows.iter().map(|row| row.recipient_user_id));
    let context =
        get_notification_context(database, &viewer_ids, &rows).await?;

    Ok(rows
        .into_iter()
        .map(|row| {
            let viewer_id = row.recipient_user_id;
            shape_notification(row, viewer_id, &context)
        })
        .collect())
}

async fn get_notification_context(
    database: &DatabaseConnection,
    viewer_ids: &[Uuid],
    rows: &[notifications::Model],
) -> AppResult<NotificationContext> {
    let actor_ids = unique(rows.iter().filter_map(|row| row.actor_user_id));
    let message_ids = unique(rows.iter().filter_map(|row| row.message_id));
    let poll_ids = unique(rows.iter().filter_map(|row| row.poll_id));
    let role_ids = unique(rows.iter().filter_map(|row| row.server_role_id));
    let event_ids = unique(rows.iter().filter_map(|row| row.event_id));

    let moderation_action_ids =
        unique(rows.iter().filter_map(|row| row.moderation_action_id));

    let server_ids = unique(
        rows.iter()
            .filter(|row| row.moderation_action_id.is_some())
            .map(|row| row.server_id),
    );

    let actors = get_all_by_ids(
        users::Entity::find(),
        users::Column::Id,
        &actor_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|user| (user.id, user))
    .collect();
    let profile_pictures =
        users_service::get_user_profile_pictures_map(database, &actor_ids)
            .await?;

    let moderation_actions = get_all_by_ids(
        moderation_actions::Entity::find(),
        moderation_actions::Column::Id,
        &moderation_action_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|action| (action.id, action))
    .collect::<HashMap<Uuid, moderation_actions::Model>>();
    let moderated_target_ids = |kind: ModerationTargetKind| {
        unique(
            moderation_actions
                .values()
                .filter(|action| action.target_kind == kind)
                .map(|action| action.target_id),
        )
    };
    let forum_posts = get_all_by_ids(
        forum_posts::Entity::find(),
        forum_posts::Column::Id,
        &moderated_target_ids(ModerationTargetKind::ForumPost),
        database,
    )
    .await?
    .into_iter()
    .map(|post| (post.id, post))
    .collect::<HashMap<Uuid, forum_posts::Model>>();
    let message_ids = unique(
        message_ids
            .iter()
            .copied()
            .chain(moderated_target_ids(ModerationTargetKind::Message))
            .chain(forum_posts.values().map(|post| post.root_message_id)),
    );
    let servers = get_all_by_ids(
        servers::Entity::find(),
        servers::Column::Id,
        &server_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|server| (server.id, server))
    .collect();

    let mut messages = get_all_by_ids(
        messages::Entity::find(),
        messages::Column::Id,
        &message_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|message| (message.id, message))
    .collect::<HashMap<Uuid, messages::Model>>();

    let replied_to_ids = unique(messages.values().flat_map(|message| {
        [message.thread_root_id, message.parent_message_id]
            .into_iter()
            .flatten()
    }));
    for message in get_all_by_ids(
        messages::Entity::find(),
        messages::Column::Id,
        &replied_to_ids,
        database,
    )
    .await?
    {
        messages.entry(message.id).or_insert(message);
    }

    let poll_ids = unique(
        poll_ids
            .iter()
            .copied()
            .chain(messages.values().filter_map(|m| m.thread_poll_id))
            .chain(moderated_target_ids(ModerationTargetKind::Poll)),
    );
    let polls = get_all_by_ids(
        polls::Entity::find(),
        polls::Column::Id,
        &poll_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|poll| (poll.id, poll))
    .collect::<HashMap<Uuid, polls::Model>>();

    let server_roles = get_all_by_ids(
        server_roles::Entity::find(),
        server_roles::Column::Id,
        &role_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|role| (role.id, role))
    .collect();

    let events = get_all_by_ids(
        events::Entity::find(),
        events::Column::Id,
        &event_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|event| (event.id, event))
    .collect();

    // Derived rather than stored: the post whose root message is the notified
    // message, or that message's thread root
    let root_message_ids = unique(messages.values().flat_map(|message| {
        [Some(message.id), message.thread_root_id]
            .into_iter()
            .flatten()
    }));
    let forum_posts_by_root = get_all_by_ids(
        forum_posts::Entity::find(),
        forum_posts::Column::RootMessageId,
        &root_message_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|post| (post.root_message_id, post.id))
    .collect();

    // A forum-hosted proposal is read through its post, not a channel feed
    let forum_posts_by_poll = get_all_by_ids(
        forum_posts::Entity::find(),
        forum_posts::Column::PollId,
        &poll_ids,
        database,
    )
    .await?
    .into_iter()
    .filter_map(|post| post.poll_id.map(|poll_id| (poll_id, post.id)))
    .collect();

    let channel_ids = unique(
        rows.iter()
            .filter_map(|row| row.channel_id)
            .chain(messages.values().map(|message| message.channel_id))
            .chain(polls.values().map(|poll| poll.channel_id)),
    );
    let channels = get_all_by_ids(
        channels::Entity::find(),
        channels::Column::Id,
        &channel_ids,
        database,
    )
    .await?
    .into_iter()
    .map(|channel| (channel.id, channel))
    .collect();
    let readable_channels_by_viewer =
        readable_channels(database, viewer_ids, &channel_ids).await?;

    Ok(NotificationContext {
        actors,
        profile_pictures,
        channels,
        readable_channels_by_viewer,
        messages,
        forum_posts_by_root,
        forum_posts_by_poll,
        polls,
        server_roles,
        events,
        moderation_actions,
        forum_posts,
        servers,
    })
}

fn shape_notification(
    row: notifications::Model,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationResponse {
    let actor = row.actor_user_id.and_then(|actor_id| {
        context
            .actors
            .get(&actor_id)
            .map(|actor| NotificationUserResponse {
                id: actor.id.to_string(),
                name: actor.name.clone(),
                display_name: actor.display_name.clone(),
                profile_picture: context
                    .profile_pictures
                    .get(&actor_id)
                    .cloned(),
            })
    });

    NotificationResponse {
        id: row.id.to_string(),
        kind: row.kind.as_str(),
        server_id: row.server_id.to_string(),
        channel_id: row.channel_id.map(|id| id.to_string()),
        actor,
        vote_type: row.vote_type.map(|vote_type| vote_type.as_str()),
        moderation_reason: row
            .moderation_action_id
            .and_then(|action_id| context.moderation_actions.get(&action_id))
            .and_then(|action| action.reason.clone()),
        unread_count: row.unread_count,
        read_at: row.read_at.map(serialize_timestamp),
        created_at: serialize_timestamp(row.created_at),
        target: shape_target(&row, viewer_id, context),
    }
}

fn shape_target(
    row: &notifications::Model,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    if let Some(message_id) = row.message_id {
        return shape_message_target(row, message_id, viewer_id, context);
    }
    if let Some(poll_id) = row.poll_id {
        return shape_poll_target(row, poll_id, viewer_id, context);
    }
    if let Some(role_id) = row.server_role_id {
        return shape_server_role_target(row, role_id, context);
    }
    if let Some(event_id) = row.event_id {
        return shape_event_target(row, event_id, context);
    }
    if let Some(action_id) = row.moderation_action_id {
        return shape_moderation_target(row, action_id, viewer_id, context);
    }
    unavailable()
}

fn shape_moderation_target(
    row: &notifications::Model,
    action_id: Uuid,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(action) = context
        .moderation_actions
        .get(&action_id)
        .filter(|action| action.server_id == Some(row.server_id))
    else {
        return unavailable();
    };

    match row.kind {
        NotificationKind::MessageRemoved => {
            let in_call = context
                .messages
                .get(&action.target_id)
                .is_some_and(|message| message.call_id.is_some());
            if in_call {
                return shape_channel_target(row, viewer_id, context);
            }
            shape_message_target(row, action.target_id, viewer_id, context)
        }
        NotificationKind::ForumPostRemoved => {
            match context.forum_posts.get(&action.target_id) {
                Some(post) => shape_message_target(
                    row,
                    post.root_message_id,
                    viewer_id,
                    context,
                ),
                None => unavailable(),
            }
        }
        NotificationKind::PollHidden => {
            shape_poll_target(row, action.target_id, viewer_id, context)
        }
        NotificationKind::CallParticipantRemoved => {
            shape_channel_target(row, viewer_id, context)
        }
        NotificationKind::MemberRemoved | NotificationKind::MemberBanned => {
            match context.servers.get(&row.server_id) {
                Some(server) => NotificationTargetResponse {
                    kind: "server",
                    available: true,
                    server_name: Some(server.name.clone()),
                    ..Default::default()
                },
                None => unavailable(),
            }
        }
        _ => unavailable(),
    }
}

fn shape_channel_target(
    row: &notifications::Model,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(channel_id) = row.channel_id else {
        return unavailable();
    };
    if !channel_is_in_server(channel_id, row.server_id, context)
        || !viewer_can_read_channel(viewer_id, channel_id, context)
    {
        return unavailable();
    }

    NotificationTargetResponse {
        kind: "channel",
        available: true,
        channel_id: Some(channel_id.to_string()),
        channel_name: channel_name(channel_id, context),
        ..Default::default()
    }
}

fn shape_message_target(
    row: &notifications::Model,
    message_id: Uuid,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(message) = context.messages.get(&message_id) else {
        return unavailable();
    };
    if row.channel_id != Some(message.channel_id)
        || !channel_is_in_server(message.channel_id, row.server_id, context)
        || !viewer_can_read_channel(viewer_id, message.channel_id, context)
    {
        return unavailable();
    }

    let (thread_root_id, thread_root_kind) =
        match (message.thread_root_id, message.thread_poll_id) {
            (Some(root_id), _) => (Some(root_id.to_string()), Some("message")),
            (_, Some(poll_id)) => (Some(poll_id.to_string()), Some("poll")),
            _ => (None, None),
        };
    let forum_post_id = message.thread_root_id.unwrap_or(message.id);
    let forum_post_id = context
        .forum_posts_by_root
        .get(&forum_post_id)
        .map(|post_id| post_id.to_string());

    NotificationTargetResponse {
        kind: "message",
        available: true,
        channel_id: Some(message.channel_id.to_string()),
        channel_name: channel_name(message.channel_id, context),
        message_id: Some(message.id.to_string()),
        thread_root_id,
        thread_root_kind,
        forum_post_id,
        replied_to: replied_to(message, viewer_id, context),
        ..Default::default()
    }
}

fn replied_to(
    message: &messages::Model,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> Option<&'static str> {
    let authored = |id: Option<Uuid>| {
        id.and_then(|id| context.messages.get(&id))
            .is_some_and(|message| message.user_id == viewer_id)
    };
    if authored(message.parent_message_id) || authored(message.thread_root_id) {
        return Some("message");
    }

    let poll = message
        .thread_poll_id
        .and_then(|poll_id| context.polls.get(&poll_id))?;
    (poll.user_id == viewer_id).then_some(match poll.poll_type {
        PollType::Proposal => "proposal",
        _ => "poll",
    })
}

fn shape_poll_target(
    row: &notifications::Model,
    poll_id: Uuid,
    viewer_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(poll) = context.polls.get(&poll_id) else {
        return unavailable();
    };
    if row.channel_id != Some(poll.channel_id)
        || !channel_is_in_server(poll.channel_id, row.server_id, context)
        || !viewer_can_read_channel(viewer_id, poll.channel_id, context)
    {
        return unavailable();
    }

    NotificationTargetResponse {
        kind: "poll",
        available: true,
        channel_id: Some(poll.channel_id.to_string()),
        channel_name: channel_name(poll.channel_id, context),
        forum_post_id: context
            .forum_posts_by_poll
            .get(&poll.id)
            .map(|post_id| post_id.to_string()),
        poll_id: Some(poll.id.to_string()),
        ..Default::default()
    }
}

fn shape_server_role_target(
    row: &notifications::Model,
    role_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(role) = context
        .server_roles
        .get(&role_id)
        .filter(|role| role.server_id == row.server_id)
    else {
        return unavailable();
    };

    NotificationTargetResponse {
        kind: "serverRole",
        available: true,
        server_role_id: Some(role.id.to_string()),
        server_role_name: Some(role.name.clone()),
        ..Default::default()
    }
}

fn shape_event_target(
    row: &notifications::Model,
    event_id: Uuid,
    context: &NotificationContext,
) -> NotificationTargetResponse {
    let Some(event) = context
        .events
        .get(&event_id)
        .filter(|event| event.server_id == row.server_id)
    else {
        return unavailable();
    };

    NotificationTargetResponse {
        kind: "event",
        available: true,
        event_id: Some(event.id.to_string()),
        event_name: Some(event.name.clone()),
        ..Default::default()
    }
}

pub(super) fn server_relative_path(
    target: &NotificationTargetResponse,
) -> Option<String> {
    if !target.available || target.kind == "server" {
        return None;
    }
    if target.kind == "serverRole" {
        return Some(String::new());
    }
    if target.kind == "event" {
        if let Some(event_id) = &target.event_id {
            return Some(format!("/events/{event_id}"));
        }
    }

    let channel_path = format!("/c/{}", target.channel_id.as_ref()?);
    if let Some(forum_post_id) = &target.forum_post_id {
        let reply = match (&target.thread_root_id, &target.message_id) {
            (Some(_), Some(message_id)) => format!("?reply={message_id}"),
            _ => String::new(),
        };
        return Some(format!("{channel_path}/posts/{forum_post_id}{reply}"));
    }
    if let Some(thread_root_id) = &target.thread_root_id {
        let mut params = vec![format!("thread={thread_root_id}")];
        if let Some(message_id) = &target.message_id {
            params.push(format!("reply={message_id}"));
        }
        if target.thread_root_kind == Some("poll") {
            params.push("threadKind=poll".to_string());
            params.push(format!("poll={thread_root_id}"));
        } else {
            params.push(format!("message={thread_root_id}"));
        }
        return Some(format!("{channel_path}?{}", params.join("&")));
    }
    if let Some(poll_id) = &target.poll_id {
        return Some(format!("{channel_path}?poll={poll_id}"));
    }
    if let Some(message_id) = &target.message_id {
        return Some(format!("{channel_path}?message={message_id}"));
    }
    Some(channel_path)
}

fn unavailable() -> NotificationTargetResponse {
    NotificationTargetResponse {
        kind: "unavailable",
        available: false,
        ..Default::default()
    }
}

fn channel_name(
    channel_id: Uuid,
    context: &NotificationContext,
) -> Option<String> {
    context
        .channels
        .get(&channel_id)
        .map(|channel| channel.name.clone())
}

async fn readable_channels(
    database: &DatabaseConnection,
    viewer_ids: &[Uuid],
    channel_ids: &[Uuid],
) -> AppResult<HashMap<Uuid, HashSet<Uuid>>> {
    if viewer_ids.is_empty() || channel_ids.is_empty() {
        return Ok(HashMap::new());
    }

    let memberships = channel_members::Entity::find()
        .filter(
            channel_members::Column::UserId.is_in(viewer_ids.iter().copied()),
        )
        .filter(
            channel_members::Column::ChannelId
                .is_in(channel_ids.iter().copied()),
        )
        .all(database)
        .await
        .map_err(internal_error)?;
    let mut readable_by_viewer: HashMap<Uuid, HashSet<Uuid>> = HashMap::new();
    for membership in memberships {
        readable_by_viewer
            .entry(membership.user_id)
            .or_default()
            .insert(membership.channel_id);
    }
    Ok(readable_by_viewer)
}

fn viewer_can_read_channel(
    viewer_id: Uuid,
    channel_id: Uuid,
    context: &NotificationContext,
) -> bool {
    context
        .readable_channels_by_viewer
        .get(&viewer_id)
        .is_some_and(|channel_ids| channel_ids.contains(&channel_id))
}

fn channel_is_in_server(
    channel_id: Uuid,
    server_id: Uuid,
    context: &NotificationContext,
) -> bool {
    context
        .channels
        .get(&channel_id)
        .is_some_and(|channel| channel.server_id == server_id)
}

async fn get_all_by_ids<E, C>(
    select: sea_orm::Select<E>,
    column: C,
    ids: &[Uuid],
    database: &DatabaseConnection,
) -> AppResult<Vec<E::Model>>
where
    E: EntityTrait,
    C: ColumnTrait,
{
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    select
        .filter(column.is_in(ids.iter().copied()))
        .all(database)
        .await
        .map_err(internal_error)
}

fn unique(ids: impl Iterator<Item = Uuid>) -> Vec<Uuid> {
    let mut seen = HashSet::new();
    ids.filter(|id| seen.insert(*id)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(kind: &'static str) -> NotificationTargetResponse {
        NotificationTargetResponse {
            kind,
            available: true,
            channel_id: Some("channel-1".to_string()),
            ..Default::default()
        }
    }

    #[test]
    fn thread_reply_path_opens_the_thread() {
        let target = NotificationTargetResponse {
            message_id: Some("reply-1".to_string()),
            thread_root_id: Some("root-1".to_string()),
            ..target("message")
        };

        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1?thread=root-1&reply=reply-1&message=root-1"),
        );
    }

    #[test]
    fn poll_thread_reply_path_opens_the_poll_thread() {
        let target = NotificationTargetResponse {
            message_id: Some("reply-1".to_string()),
            thread_root_id: Some("poll-1".to_string()),
            thread_root_kind: Some("poll"),
            ..target("message")
        };

        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1?thread=poll-1&reply=reply-1&threadKind=poll&poll=poll-1"),
        );
    }

    #[test]
    fn decision_path_focuses_the_poll_unless_it_has_a_forum_post() {
        let mut target = NotificationTargetResponse {
            poll_id: Some("poll-1".to_string()),
            ..target("poll")
        };
        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1?poll=poll-1"),
        );

        target.forum_post_id = Some("post-1".to_string());
        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1/posts/post-1"),
        );
    }

    #[test]
    fn forum_reply_path_opens_the_post() {
        let target = NotificationTargetResponse {
            message_id: Some("reply-1".to_string()),
            thread_root_id: Some("root-1".to_string()),
            forum_post_id: Some("post-1".to_string()),
            ..target("message")
        };

        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1/posts/post-1?reply=reply-1"),
        );
    }

    #[test]
    fn message_path_focuses_the_message() {
        let target = NotificationTargetResponse {
            message_id: Some("message-1".to_string()),
            ..target("message")
        };

        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/c/channel-1?message=message-1"),
        );
    }

    #[test]
    fn event_path_opens_the_event() {
        let target = NotificationTargetResponse {
            kind: "event",
            available: true,
            event_id: Some("event-1".to_string()),
            ..Default::default()
        };

        assert_eq!(
            server_relative_path(&target).as_deref(),
            Some("/events/event-1"),
        );
    }

    #[test]
    fn unavailable_target_has_no_path() {
        assert_eq!(server_relative_path(&unavailable()), None);
    }
}
