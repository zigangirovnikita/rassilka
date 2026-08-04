use crate::app_data::{
    count_sent_today, load_account, load_campaign, load_next_task, log_event, set_worker_state,
};
use crate::models::{Account, QueueTask};
use crate::storage::{db, display_time, now_string, now_unix};
use crate::worker;
use rusqlite::{params, Connection};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;

static WORKER_RUNNING: AtomicBool = AtomicBool::new(false);
static WORKER_STOP: AtomicBool = AtomicBool::new(false);
static WORKER_PAUSE: AtomicBool = AtomicBool::new(false);

pub fn start(app: AppHandle) -> Result<(), String> {
    if WORKER_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Отправка уже идет. Дождитесь завершения или нажмите «Стоп».".to_string());
    }
    WORKER_STOP.store(false, Ordering::SeqCst);
    WORKER_PAUSE.store(false, Ordering::SeqCst);
    let connection = db(&app)?;
    connection
        .execute(
            "UPDATE messages SET status = 'waiting', error = NULL WHERE status = 'processing'",
            [],
        )
        .map_err(|error| error.to_string())?;
    set_worker_state(&connection, "running", "Запуск очереди", None, None)?;
    log_event(&connection, "info", "Очередь запущена", None)?;

    let app_for_worker = app.clone();
    thread::spawn(move || {
        if let Err(error) = run_loop(app_for_worker.clone()) {
            if let Ok(connection) = db(&app_for_worker) {
                let _ = set_worker_state(&connection, "error", &error, None, None);
                let _ = log_event(&connection, "error", &error, None);
            }
        }
        WORKER_RUNNING.store(false, Ordering::SeqCst);
    });
    Ok(())
}

pub fn pause(app: AppHandle) -> Result<(), String> {
    WORKER_PAUSE.store(true, Ordering::SeqCst);
    let connection = db(&app)?;
    set_worker_state(
        &connection,
        "paused",
        "Пауза после текущего сообщения",
        None,
        None,
    )?;
    log_event(&connection, "info", "Пауза запрошена", None)
}

pub fn stop(app: AppHandle) -> Result<(), String> {
    WORKER_STOP.store(true, Ordering::SeqCst);
    let connection = db(&app)?;
    set_worker_state(
        &connection,
        "stopping",
        "Остановка после текущего шага",
        None,
        None,
    )?;
    log_event(&connection, "warning", "Остановка запрошена", None)
}

fn run_loop(app: AppHandle) -> Result<(), String> {
    loop {
        if WORKER_STOP.load(Ordering::SeqCst) || WORKER_PAUSE.load(Ordering::SeqCst) {
            let connection = db(&app)?;
            if WORKER_PAUSE.load(Ordering::SeqCst) {
                set_worker_state(&connection, "paused", "Пауза", None, None)?;
                log_event(&connection, "info", "Очередь поставлена на паузу", None)?;
            } else {
                set_worker_state(&connection, "idle", "Остановлен", None, None)?;
                log_event(&connection, "info", "Очередь остановлена", None)?;
            }
            return Ok(());
        }
        let connection = db(&app)?;
        let account = load_account(&connection)
            .ok_or_else(|| "Сначала подключите Instagram аккаунт".to_string())?;
        if !account.connected {
            return Err("Сначала подтвердите вход в Instagram аккаунт".to_string());
        }
        let campaign = load_campaign(&connection)?;
        if !is_inside_schedule(&campaign.schedule_start, &campaign.schedule_end) {
            set_worker_state(&connection, "idle", "Сейчас вне рабочего времени", None, None)?;
            log_event(&connection, "info", "Очередь ждет рабочего времени", None)?;
            return Ok(());
        }
        if count_sent_today(&connection)? >= campaign.daily_limit {
            set_worker_state(&connection, "idle", "Дневной лимит исчерпан", None, None)?;
            log_event(&connection, "warning", "Дневной лимит исчерпан", None)?;
            return Ok(());
        }
        let Some(task) = load_next_task(&connection)? else {
            set_worker_state(&connection, "idle", "В очереди нет сообщений", None, None)?;
            log_event(&connection, "success", "Очередь завершена", None)?;
            return Ok(());
        };
        process_task(&connection, &account, &task)?;

        if load_next_task(&connection)?.is_none() {
            continue;
        }
        let delay =
            next_delay_seconds(campaign.min_interval_minutes, campaign.max_interval_minutes);
        let next_at = (now_unix() + delay).to_string();
        set_worker_state(
            &connection,
            "waiting",
            "Ожидание следующего интервала",
            None,
            Some(&next_at),
        )?;
        sleep_interruptibly(delay);
    }
}

fn process_task(
    connection: &Connection,
    account: &Account,
    task: &QueueTask,
) -> Result<(), String> {
    connection
        .execute(
            "UPDATE campaigns SET last_run_at = ? WHERE id = 1",
            [display_time()],
        )
        .map_err(|error| error.to_string())?;
    connection
        .execute(
            "UPDATE messages SET status = 'processing', error = NULL WHERE id = ?",
            [task.id],
        )
        .map_err(|error| error.to_string())?;
    set_worker_state(
        connection,
        "running",
        &format!("Отправка @{}", task.instagram_username),
        Some(task.id),
        None,
    )?;
    log_event(
        connection,
        "info",
        &format!("Открываю профиль @{}", task.instagram_username),
        Some(task.id),
    )?;

    let profile_dir = PathBuf::from(&account.profile_dir);
    match worker::send_message(&profile_dir, task) {
        Ok(()) => {
            connection
                .execute(
                    "UPDATE messages SET status = 'success', sent_at = ?, error = NULL WHERE id = ?",
                    params![now_string(), task.id],
                )
                .map_err(|error| error.to_string())?;
            log_event(
                connection,
                "success",
                &format!("@{} отправлено", task.instagram_username),
                Some(task.id),
            )?;
        }
        Err(error) => {
            connection
                .execute(
                    "UPDATE messages SET status = 'failed', error = ? WHERE id = ?",
                    params![error, task.id],
                )
                .map_err(|db_error| db_error.to_string())?;
            log_event(
                connection,
                "error",
                &format!("@{} ошибка: {}", task.instagram_username, error),
                Some(task.id),
            )?;
        }
    }
    Ok(())
}

fn sleep_interruptibly(seconds: i64) {
    for _ in 0..seconds.max(0) {
        if WORKER_STOP.load(Ordering::SeqCst) || WORKER_PAUSE.load(Ordering::SeqCst) {
            return;
        }
        thread::sleep(Duration::from_secs(1));
    }
}

fn next_delay_seconds(min_minutes: i64, max_minutes: i64) -> i64 {
    let min = min_minutes.max(0) * 60;
    let max = max_minutes.max(min_minutes).max(0) * 60;
    let spread = (max - min).max(0);
    min + if spread == 0 {
        0
    } else {
        now_unix() % (spread + 1)
    }
}

fn is_inside_schedule(start: &str, end: &str) -> bool {
    let Some(current) = minutes_now() else {
        return true;
    };
    let Some(start_minutes) = parse_minutes(start) else {
        return true;
    };
    let Some(end_minutes) = parse_minutes(end) else {
        return true;
    };
    if start_minutes <= end_minutes {
        current >= start_minutes && current <= end_minutes
    } else {
        current >= start_minutes || current <= end_minutes
    }
}

fn minutes_now() -> Option<i64> {
    let value = display_time();
    parse_minutes(&value)
}

fn parse_minutes(value: &str) -> Option<i64> {
    let (hour, minute) = value.split_once(':')?;
    let hour = hour.parse::<i64>().ok()?;
    let minute = minute.parse::<i64>().ok()?;
    if !(0..=23).contains(&hour) || !(0..=59).contains(&minute) {
        return None;
    }
    Some(hour * 60 + minute)
}
