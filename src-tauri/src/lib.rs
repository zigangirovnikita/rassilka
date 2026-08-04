mod app_data;
mod chrome_debug;
mod commands;
mod models;
mod queue_runtime;
mod storage;
mod worker;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard,
            commands::save_campaign,
            commands::import_rows,
            commands::connect_account,
            commands::confirm_account,
            commands::start_worker,
            commands::pause_worker,
            commands::stop_worker,
            commands::retry_failed,
            commands::retry_message,
            commands::skip_message,
            commands::delete_message
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
