use axum::http::StatusCode;
use chrono::Utc;
use entity::{
    channel_members,
    enums::{
        InstanceAbilitySubject, InstanceRoleAbilityAction, ModerationAction,
        ModerationTargetKind,
    },
    instance_role_members, instance_role_permissions, moderation_actions,
    push_subscriptions, server_members, user_images, users,
};
use sea_orm::{
    prelude::Uuid, ActiveModelTrait, ColumnTrait, ConnectionTrait,
    DatabaseConnection, DatabaseTransaction, EntityTrait, IntoActiveModel,
    QueryFilter, QueryOrder, QuerySelect, Set, Statement, TransactionTrait,
};
use std::path::Path;

use super::{
    service::{get_user_profile_pictures_map, internal_error, AccountStatus},
    types::{
        AccountModerationState, InstanceUserResponse, InstanceUsersResponse,
        UserModerationResponse,
    },
};
use crate::{
    authz::{LoadedPermissions, PermissionScope},
    calls::{self, LiveKitConfig},
    common::{
        pagination::{finish_page, older_than_cursor, PaginationCursor},
        storage::remove_stored_files,
        ApiError, AppResult,
    },
    forum, instance, messages,
    moderation::{self, ModerationRecord},
    pub_sub::PubSubService,
    servers,
};

const DELETED_USER_DISPLAY_NAME: &str = "Deleted user";
const MAX_USERS_PAGE_SIZE: u64 = 100;
const ACCOUNT_MODERATION_LOCK_KEY: i64 = 0x707261786973;

pub(super) struct AccountModeration {
    pub(super) actor_user_id: Uuid,
    pub(super) target_user_id: Uuid,
    pub(super) reason: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum AccountAction {
    Suspend,
    Delete,
}

impl AccountAction {
    fn permission(self) -> &'static str {
        match self {
            Self::Suspend => "update",
            Self::Delete => "delete",
        }
    }
}

pub(super) async fn can_moderate_accounts(
    database: &DatabaseConnection,
    user_id: Uuid,
) -> AppResult<()> {
    let permissions =
        LoadedPermissions::load(database, user_id, PermissionScope::Instance)
            .await?;
    if can_moderate_accounts_with(&permissions) {
        Ok(())
    } else {
        Err(ApiError::new(StatusCode::FORBIDDEN, "Forbidden."))
    }
}

pub(super) async fn get_user_moderation(
    database: &DatabaseConnection,
    actor_user_id: Uuid,
    target_user_id: Uuid,
    server_id: Option<Uuid>,
) -> AppResult<UserModerationResponse> {
    let target = users::Entity::find_by_id(target_user_id)
        .one(database)
        .await
        .map_err(internal_error)?
        .ok_or_else(|| {
            ApiError::new(StatusCode::NOT_FOUND, "User not found.")
        })?;
    let scope = server_id
        .map(PermissionScope::ServerOrInstance)
        .unwrap_or(PermissionScope::Instance);
    let actor_permissions =
        LoadedPermissions::load(database, actor_user_id, scope).await?;
    let target_permissions =
        LoadedPermissions::load(database, target_user_id, scope).await?;
    let account = get_account_moderation_state(
        actor_user_id,
        &target,
        &actor_permissions,
        &target_permissions,
    );
    let server = match server_id {
        Some(server_id) => {
            servers::get_member_moderation_state(
                database,
                actor_user_id,
                target.id,
                server_id,
                &actor_permissions,
                &target_permissions,
            )
            .await?
        }
        None => None,
    };

    if account.is_none() && server.is_none() {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Forbidden."));
    }
    Ok(UserModerationResponse { account, server })
}

fn get_account_moderation_state(
    actor_user_id: Uuid,
    target: &users::Model,
    actor_permissions: &LoadedPermissions,
    target_permissions: &LoadedPermissions,
) -> Option<AccountModerationState> {
    if !can_moderate_accounts_with(actor_permissions) {
        return None;
    }
    Some(AccountModerationState {
        locked: target.locked,
        deleted_at: target.deleted_at.map(|value| value.to_rfc3339()),
        can_be_moderated: actor_user_id != target.id
            && !is_protected_account_with(
                actor_permissions,
                target_permissions,
            ),
    })
}

fn can_moderate_accounts_with(permissions: &LoadedPermissions) -> bool {
    permissions.allows("update", "User", PermissionScope::Instance)
        || permissions.allows("delete", "User", PermissionScope::Instance)
}

fn is_protected_account_with(
    actor: &LoadedPermissions,
    target: &LoadedPermissions,
) -> bool {
    let protected = can_moderate_accounts_with(target)
        || target.allows("manage", "all", PermissionScope::Instance)
        || target.allows("manage", "InstanceRole", PermissionScope::Instance);
    protected && !actor.allows("manage", "all", PermissionScope::Instance)
}

pub(super) async fn list_instance_users(
    database: &DatabaseConnection,
    actor_user_id: Uuid,
    before: Option<&str>,
    limit: Option<u64>,
) -> AppResult<InstanceUsersResponse> {
    can_moderate_accounts(database, actor_user_id).await?;
    let limit = limit.unwrap_or(50).clamp(1, MAX_USERS_PAGE_SIZE);
    let cursor = before.map(PaginationCursor::parse).transpose()?;

    let mut query = users::Entity::find();
    if let Some(cursor) = cursor {
        query = query.filter(older_than_cursor(
            users::Column::CreatedAt,
            users::Column::Id,
            cursor,
        ));
    }
    let mut records = query
        .order_by_desc(users::Column::CreatedAt)
        .order_by_desc(users::Column::Id)
        .limit(limit + 1)
        .all(database)
        .await
        .map_err(internal_error)?;
    let (next_cursor, has_more) =
        finish_page(&mut records, limit, |user| PaginationCursor {
            created_at: user.created_at,
            id: user.id,
        });
    let user_ids = records.iter().map(|user| user.id).collect::<Vec<_>>();
    let profile_pictures =
        get_user_profile_pictures_map(database, &user_ids).await?;

    Ok(InstanceUsersResponse {
        users: records
            .into_iter()
            .map(|user| InstanceUserResponse {
                id: user.id.to_string(),
                profile_picture: profile_pictures.get(&user.id).cloned(),
                name: user.name,
                display_name: user.display_name,
                anonymous: user.anonymous,
                locked: user.locked,
                deleted_at: user.deleted_at.map(|value| value.to_rfc3339()),
                created_at: user.created_at.to_rfc3339(),
            })
            .collect(),
        next_cursor,
        has_more,
    })
}

pub(super) async fn suspend_user(
    database: &DatabaseConnection,
    request: AccountModeration,
) -> AppResult<()> {
    let reason = moderation::normalize_reason(request.reason.as_deref(), true)?;
    ensure_account_can_be_moderated(database, &request, AccountAction::Suspend)
        .await?;

    let transaction = database.begin().await.map_err(internal_error)?;
    lock_account_moderation(&transaction).await?;
    let user = lock_user(&transaction, request.target_user_id).await?;
    ensure_not_last_active_admin(&transaction, user.id).await?;
    if !user.locked {
        let mut active = user.into_active_model();
        active.locked = Set(true);
        active.updated_at = Set(Utc::now().fixed_offset());
        active.update(&transaction).await.map_err(internal_error)?;
        moderation::record_action(
            &transaction,
            account_record(&request, ModerationAction::SuspendUser, reason),
        )
        .await?;
    }
    transaction.commit().await.map_err(internal_error)?;

    Ok(())
}

pub(super) async fn restore_user(
    database: &DatabaseConnection,
    request: AccountModeration,
) -> AppResult<()> {
    let reason =
        moderation::normalize_reason(request.reason.as_deref(), false)?;
    ensure_account_can_be_moderated(database, &request, AccountAction::Suspend)
        .await?;

    let transaction = database.begin().await.map_err(internal_error)?;
    lock_account_moderation(&transaction).await?;
    let user = lock_user(&transaction, request.target_user_id).await?;
    if user.deleted_at.is_some() {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "Deleted accounts cannot be restored.",
        ));
    }
    if user.locked {
        let mut active = user.into_active_model();
        active.locked = Set(false);
        active.updated_at = Set(Utc::now().fixed_offset());
        active.update(&transaction).await.map_err(internal_error)?;
        moderation::record_action(
            &transaction,
            account_record(&request, ModerationAction::RestoreUser, reason),
        )
        .await?;
    }
    transaction.commit().await.map_err(internal_error)?;

    Ok(())
}

pub(super) async fn delete_user(
    database: &DatabaseConnection,
    upload_root: &Path,
    request: AccountModeration,
) -> AppResult<()> {
    let reason = moderation::normalize_reason(request.reason.as_deref(), true)?;
    ensure_account_can_be_moderated(database, &request, AccountAction::Delete)
        .await?;

    let transaction = database.begin().await.map_err(internal_error)?;
    lock_account_moderation(&transaction).await?;
    let user = lock_user(&transaction, request.target_user_id).await?;
    if user.deleted_at.is_some() {
        transaction.commit().await.map_err(internal_error)?;
        return Ok(());
    }
    ensure_not_last_active_admin(&transaction, user.id).await?;

    let target_label = user.display_name.clone().unwrap_or(user.name.clone());
    let mut storage_keys =
        messages::erase_user_messages(&transaction, user.id).await?;
    forum::moderation::erase_user_forum_posts(&transaction, user.id).await?;
    storage_keys.extend(delete_user_images(&transaction, user.id).await?);
    remove_memberships(&transaction, user.id).await?;
    push_subscriptions::Entity::delete_many()
        .filter(push_subscriptions::Column::UserId.eq(user.id))
        .exec(&transaction)
        .await
        .map_err(internal_error)?;

    let now = Utc::now().fixed_offset();
    let suffix = user.id.simple().to_string()[..8].to_owned();
    let mut active = user.into_active_model();
    active.name = Set(format!("deleted_{suffix}"));
    active.display_name = Set(Some(DELETED_USER_DISPLAY_NAME.to_owned()));
    active.email = Set(None);
    active.password = Set(None);
    active.bio = Set(None);
    active.locked = Set(true);
    active.deleted_at = Set(Some(now));
    active.updated_at = Set(now);
    active.update(&transaction).await.map_err(internal_error)?;
    moderation::record_action(
        &transaction,
        account_record(&request, ModerationAction::DeleteUser, reason)
            .with_target_label(target_label),
    )
    .await?;
    transaction.commit().await.map_err(internal_error)?;

    remove_stored_files(upload_root, &storage_keys).await;
    Ok(())
}

pub(crate) async fn get_account_moderation(
    database: &DatabaseConnection,
    user_id: Uuid,
    status: AccountStatus,
) -> AppResult<Option<moderation_actions::Model>> {
    let action = match status {
        AccountStatus::Active => return Ok(None),
        AccountStatus::Suspended => ModerationAction::SuspendUser,
        AccountStatus::Deleted => ModerationAction::DeleteUser,
    };
    moderation_actions::Entity::find()
        .filter(moderation_actions::Column::ServerId.is_null())
        .filter(
            moderation_actions::Column::TargetKind
                .eq(ModerationTargetKind::User),
        )
        .filter(moderation_actions::Column::TargetId.eq(user_id))
        .filter(moderation_actions::Column::Action.eq(action))
        .order_by_desc(moderation_actions::Column::CreatedAt)
        .one(database)
        .await
        .map_err(internal_error)
}

pub(super) async fn evict_account(
    database: &DatabaseConnection,
    pub_sub_service: &PubSubService,
    livekit: Option<&LiveKitConfig>,
    user_id: Uuid,
) {
    pub_sub_service.evict_user(user_id).await;
    if let Err(error) = calls::service::disconnect_user_from_calls(
        database, livekit, None, user_id,
    )
    .await
    {
        tracing::warn!("failed to disconnect moderated account: {error}");
    }
}

async fn ensure_account_can_be_moderated(
    database: &DatabaseConnection,
    request: &AccountModeration,
    action: AccountAction,
) -> AppResult<()> {
    let actor = LoadedPermissions::load(
        database,
        request.actor_user_id,
        PermissionScope::Instance,
    )
    .await?;
    if !actor.allows(action.permission(), "User", PermissionScope::Instance) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Forbidden."));
    }
    users::Entity::find_by_id(request.target_user_id)
        .one(database)
        .await
        .map_err(internal_error)?
        .ok_or_else(|| {
            ApiError::new(StatusCode::NOT_FOUND, "User not found.")
        })?;

    if request.actor_user_id == request.target_user_id {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "You cannot moderate your own account.",
        ));
    }

    let target = LoadedPermissions::load(
        database,
        request.target_user_id,
        PermissionScope::Instance,
    )
    .await?;
    if is_protected_account_with(&actor, &target) {
        Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "This account cannot be moderated.",
        ))
    } else {
        Ok(())
    }
}

async fn lock_account_moderation(
    transaction: &DatabaseTransaction,
) -> AppResult<()> {
    transaction
        .query_one(Statement::from_sql_and_values(
            transaction.get_database_backend(),
            "SELECT pg_advisory_xact_lock($1)",
            [ACCOUNT_MODERATION_LOCK_KEY.into()],
        ))
        .await
        .map_err(internal_error)?;
    Ok(())
}

async fn ensure_not_last_active_admin<C>(
    database: &C,
    user_id: Uuid,
) -> AppResult<()>
where
    C: ConnectionTrait,
{
    let admin_role_ids = instance_role_permissions::Entity::find()
        .select_only()
        .column(instance_role_permissions::Column::InstanceRoleId)
        .filter(
            instance_role_permissions::Column::Subject
                .eq(InstanceAbilitySubject::All),
        )
        .filter(
            instance_role_permissions::Column::Action
                .eq(InstanceRoleAbilityAction::Manage),
        )
        .into_tuple::<Uuid>()
        .all(database)
        .await
        .map_err(internal_error)?;
    let admin_ids = instance_role_members::Entity::find()
        .select_only()
        .column(instance_role_members::Column::UserId)
        .filter(
            instance_role_members::Column::InstanceRoleId.is_in(admin_role_ids),
        )
        .distinct()
        .into_tuple::<Uuid>()
        .all(database)
        .await
        .map_err(internal_error)?;
    if !admin_ids.contains(&user_id) {
        return Ok(());
    }

    let other_active_admins = users::Entity::find()
        .filter(users::Column::Id.is_in(admin_ids))
        .filter(users::Column::Id.ne(user_id))
        .filter(users::Column::Locked.eq(false))
        .one(database)
        .await
        .map_err(internal_error)?;
    if other_active_admins.is_some() {
        Ok(())
    } else {
        Err(ApiError::new(
            StatusCode::CONFLICT,
            "The last active instance administrator cannot be removed.",
        ))
    }
}

async fn lock_user<C>(database: &C, user_id: Uuid) -> AppResult<users::Model>
where
    C: ConnectionTrait,
{
    users::Entity::find_by_id(user_id)
        .lock_exclusive()
        .one(database)
        .await
        .map_err(internal_error)?
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "User not found."))
}

async fn delete_user_images<C>(
    database: &C,
    user_id: Uuid,
) -> AppResult<Vec<String>>
where
    C: ConnectionTrait,
{
    let images = user_images::Entity::find()
        .filter(user_images::Column::UserId.eq(user_id))
        .all(database)
        .await
        .map_err(internal_error)?;
    user_images::Entity::delete_many()
        .filter(user_images::Column::UserId.eq(user_id))
        .exec(database)
        .await
        .map_err(internal_error)?;

    Ok(images
        .into_iter()
        .filter_map(|image| image.storage_key)
        .collect())
}

async fn remove_memberships<C>(database: &C, user_id: Uuid) -> AppResult<()>
where
    C: ConnectionTrait,
{
    let server_ids = server_members::Entity::find()
        .select_only()
        .column(server_members::Column::ServerId)
        .filter(server_members::Column::UserId.eq(user_id))
        .into_tuple::<Uuid>()
        .all(database)
        .await
        .map_err(internal_error)?;
    for server_id in server_ids {
        servers::service::remove_server_members_in_transaction(
            database,
            server_id,
            &[user_id],
        )
        .await?;
    }

    channel_members::Entity::delete_many()
        .filter(channel_members::Column::UserId.eq(user_id))
        .exec(database)
        .await
        .map_err(internal_error)?;
    instance::instance_roles::service::lock_member_instance_roles(
        database, user_id,
    )
    .await?;
    instance_role_members::Entity::delete_many()
        .filter(instance_role_members::Column::UserId.eq(user_id))
        .exec(database)
        .await
        .map_err(internal_error)?;

    Ok(())
}

fn account_record(
    request: &AccountModeration,
    action: ModerationAction,
    reason: Option<String>,
) -> ModerationRecord {
    ModerationRecord::direct(
        request.actor_user_id,
        action,
        ModerationTargetKind::User,
        request.target_user_id,
        None,
        reason,
    )
}
