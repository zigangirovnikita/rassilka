use crate::app_data::{
    count_sent_today, count_status, load_account, load_campaign, load_events, load_messages,
    load_next_message, load_worker_state, log_event, update_message_status,
};
use crate::chrome_debug;
use crate::models::{AccountInput, CampaignInput, Dashboard, ImportRow, MessageActionInput, Stats};
use crate::queue_runtime;
use crate::storage::{app_root, db, now_string};
use rusqlite::params;
use std::fs;
use tauri::AppHandle;

#[tauri::command]
pub fn get_dashboard(app: AppHandle) -> Result<Dashboard, String> {
    let connection = db(&app)?;
    let account = load_account(&connection);
    let campaign = load_campaign(&connection)?;
    let messages = load_messages(&connection, 300)?;
    let next_message = load_next_message(&connection)?;
    let events = load_events(&connection)?;
    let worker_state = load_worker_state(&connection)?;

    Ok(Dashboard {
        account,
        campaign,
        messages,
        next_message,
        worker_state,
        events,
        stats: Stats {
            waiting: count_status(&connection, "waiting")?,
            processing: count_status(&connection, "processing")?,
            failed: count_status(&connection, "failed")?,
            success: count_status(&connection, "success")?,
            cancelled: count_status(&connection, "cancelled")?,
            sent_today: count_sent_today(&connection)?,
        },
    })
}

#[tauri::command]
pub fn save_campaign(app: AppHandle, campaign: CampaignInput) -> Result<(), String> {
    db(&app)?
        .execute(
            "
            UPDATE campaigns
            SET name = ?, daily_limit = ?, min_interval_minutes = ?, max_interval_minutes = ?,
                schedule_start = ?, schedule_end = ?
            WHERE id = 1
            ",
            params![
                campaign.name,
                campaign.daily_limit,
                campaign.min_interval_minutes,
                campaign.max_interval_minutes,
                campaign.schedule_start,
                campaign.schedule_end
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn import_rows(app: AppHandle, rows: Vec<ImportRow>) -> Result<usize, String> {
    let mut connection = db(&app)?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let mut inserted = 0;
    for row in &rows {
        let username = row.username.trim().trim_start_matches('@');
        let message = row.message.trim();
        if username.is_empty() || message.is_empty() {
            continue;
        }
        let duplicate: i64 = transaction
            .query_row(
                "
                SELECT COUNT(*) FROM messages
                WHERE instagram_username = ? AND message_text = ?
                  AND status IN ('waiting','scheduled','processing','success')
                ",
                params![username, message],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if duplicate > 0 {
            continue;
        }
        transaction
            .execute(
                "
                INSERT INTO messages (instagram_username, profile_url, message_text, status, created_at)
                VALUES (?, ?, ?, 'waiting', ?)
                ",
                params![
                    username,
                    format!("https://www.instagram.com/{}/", username),
                    message,
                    now_string()
                ],
            )
            .map_err(|error| error.to_string())?;
        inserted += 1;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(inserted)
}

#[tauri::command]
pub fn connect_account(app: AppHandle) -> Result<(), String> {
    let root = app_root(&app)?;
    let profile_dir = root.join("profiles").join("user_instagram_1");
    fs::create_dir_all(&profile_dir).map_err(|error| error.to_string())?;
    chrome_debug::open_instagram_profile(&profile_dir, "https://www.instagram.com/", false)?;

    let connection = db(&app)?;
    log_event(
        &connection,
        "info",
        "Chrome открыт для входа в Instagram",
        None,
    )?;
    if connection
        .query_row("SELECT connected FROM accounts WHERE id = 1", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap_or(0)
        == 1
    {
        return Ok(());
    }
    connection
        .execute(
            "
            INSERT INTO accounts (id, username, profile_dir, connected, updated_at)
            VALUES (1, 'Chrome открыт для входа', ?, 0, ?)
            ON CONFLICT(id) DO UPDATE SET
              username = excluded.username,
              profile_dir = excluded.profile_dir,
              connected = excluded.connected,
              updated_at = excluded.updated_at
            ",
            params![profile_dir.to_string_lossy(), now_string()],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn confirm_account(app: AppHandle, account: AccountInput) -> Result<(), String> {
    let username = account.username.trim().trim_start_matches('@').to_string();
    if username.is_empty() {
        return Err("Укажите Instagram ник".to_string());
    }
    let root = app_root(&app)?;
    let profile_dir = root.join("profiles").join("user_instagram_1");
    fs::create_dir_all(&profile_dir).map_err(|error| error.to_string())?;
    let connection = db(&app)?;
    connection
        .execute(
            "
            INSERT INTO accounts (id, username, profile_dir, connected, updated_at)
            VALUES (1, ?, ?, 1, ?)
            ON CONFLICT(id) DO UPDATE SET
              username = excluded.username,
              profile_dir = excluded.profile_dir,
              connected = excluded.connected,
              updated_at = excluded.updated_at
            ",
            params![username, profile_dir.to_string_lossy(), now_string()],
        )
        .map_err(|error| error.to_string())?;
    log_event(
        &connection,
        "success",
        "Instagram аккаунт подтвержден",
        None,
    )?;
    Ok(())
}

#[tauri::command]
pub fn start_worker(app: AppHandle) -> Result<(), String> {
    queue_runtime::start(app)
}

#[tauri::command]
pub fn pause_worker(app: AppHandle) -> Result<(), String> {
    queue_runtime::pause(app)
}

#[tauri::command]
pub fn stop_worker(app: AppHandle) -> Result<(), String> {
    queue_runtime::stop(app)
}

#[tauri::command]
pub fn retry_failed(app: AppHandle) -> Result<(), String> {
    let connection = db(&app)?;
    let count = connection
        .execute(
            "UPDATE messages SET status = 'waiting', error = NULL WHERE status = 'failed'",
            [],
        )
        .map_err(|error| error.to_string())?;
    log_event(
        &connection,
        "info",
        &format!("Ошибки возвращены в очередь: {}", count),
        None,
    )
}

#[tauri::command]
pub fn retry_message(app: AppHandle, input: MessageActionInput) -> Result<(), String> {
    update_message_status(&app, input.id, "waiting", None)
}

#[tauri::command]
pub fn skip_message(app: AppHandle, input: MessageActionInput) -> Result<(), String> {
    update_message_status(&app, input.id, "skipped", Some("Пропущено вручную"))
}

#[tauri::command]
pub fn delete_message(app: AppHandle, input: MessageActionInput) -> Result<(), String> {
    let connection = db(&app)?;
    connection
        .execute("DELETE FROM messages WHERE id = ?", [input.id])
        .map_err(|e| e.to_string())?;
    log_event(
        &connection,
        "warning",
        &format!("Сообщение #{} удалено", input.id),
        Some(input.id),
    )
}
