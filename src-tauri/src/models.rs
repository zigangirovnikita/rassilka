use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub struct Account {
    pub username: Option<String>,
    #[serde(rename = "profileDir")]
    pub profile_dir: String,
    pub connected: bool,
}

#[derive(Serialize)]
pub struct Campaign {
    pub name: String,
    pub daily_limit: i64,
    pub min_interval_minutes: i64,
    pub max_interval_minutes: i64,
    pub schedule_start: String,
    pub schedule_end: String,
    pub last_run_at: Option<String>,
}

#[derive(Serialize)]
pub struct Message {
    pub id: i64,
    pub instagram_username: String,
    pub profile_url: String,
    pub message_text: String,
    pub status: String,
    pub created_at: String,
    pub sent_at: Option<String>,
    pub error: Option<String>,
    pub next_run_at: Option<String>,
}

#[derive(Clone)]
pub struct QueueTask {
    pub id: i64,
    pub instagram_username: String,
    pub profile_url: String,
    pub message_text: String,
}

#[derive(Serialize)]
pub struct Stats {
    pub waiting: i64,
    pub processing: i64,
    pub failed: i64,
    pub success: i64,
    pub cancelled: i64,
    #[serde(rename = "sentToday")]
    pub sent_today: i64,
}

#[derive(Serialize)]
pub struct Dashboard {
    pub account: Option<Account>,
    pub campaign: Campaign,
    pub messages: Vec<Message>,
    #[serde(rename = "nextMessage")]
    pub next_message: Option<Message>,
    #[serde(rename = "workerState")]
    pub worker_state: WorkerState,
    pub events: Vec<EventLog>,
    pub stats: Stats,
}

#[derive(Serialize)]
pub struct WorkerState {
    pub status: String,
    pub step: String,
    #[serde(rename = "currentMessageId")]
    pub current_message_id: Option<i64>,
    #[serde(rename = "nextRunAt")]
    pub next_run_at: Option<String>,
    #[serde(rename = "canStart")]
    pub can_start: bool,
    #[serde(rename = "canPause")]
    pub can_pause: bool,
    #[serde(rename = "canStop")]
    pub can_stop: bool,
}

#[derive(Serialize)]
pub struct EventLog {
    pub id: i64,
    pub level: String,
    pub message: String,
    #[serde(rename = "messageId")]
    pub message_id: Option<i64>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Deserialize)]
pub struct CampaignInput {
    pub name: String,
    #[serde(rename = "dailyLimit")]
    pub daily_limit: i64,
    #[serde(rename = "minIntervalMinutes")]
    pub min_interval_minutes: i64,
    #[serde(rename = "maxIntervalMinutes")]
    pub max_interval_minutes: i64,
    #[serde(rename = "scheduleStart")]
    pub schedule_start: String,
    #[serde(rename = "scheduleEnd")]
    pub schedule_end: String,
}

#[derive(Deserialize)]
pub struct ImportRow {
    pub username: String,
    pub message: String,
}

#[derive(Deserialize)]
pub struct MessageActionInput {
    pub id: i64,
}

#[derive(Deserialize)]
pub struct AccountInput {
    pub username: String,
}
