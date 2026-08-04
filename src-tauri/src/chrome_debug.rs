use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{connect, Message};

const DEBUG_PORT_BASE: u16 = 9223;

pub fn start_automation_chrome(profile_dir: &Path, url: &str) -> Result<(), String> {
    let port = debug_port(profile_dir);
    log_line(profile_dir, "automation chrome restart requested");
    close_profile_chrome(profile_dir, false);
    wait_for_debug_shutdown(profile_dir, port);

    if fetch_browser_ws(port).is_ok() {
        log_line(profile_dir, "debug port still responds after profile close");
        close_profile_chrome(profile_dir, true);
        wait_for_debug_shutdown(profile_dir, port);
    }

    open_instagram_profile(profile_dir, url, true)?;
    wait_for_browser_ws(profile_dir, port)
}

pub fn open_instagram_profile(
    profile_dir: &Path,
    url: &str,
    force_debug: bool,
) -> Result<(), String> {
    let port = debug_port(profile_dir);
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command =
            Command::new("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
        command.args([
            &format!("--user-data-dir={}", profile_dir.display()),
            &format!("--remote-debugging-port={}", port),
            "--remote-allow-origins=*",
            "--no-first-run",
            "--new-window",
            url,
        ]);
        command
    };

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("cmd");
        command.args([
            "/C",
            "start",
            "chrome",
            &format!("--user-data-dir={}", profile_dir.display()),
            &format!("--remote-debugging-port={}", DEBUG_PORT),
            "--remote-allow-origins=*",
            "--no-first-run",
            "--new-window",
            url,
        ]);
        command
    };

    command
        .spawn()
        .map_err(|error| format!("Не удалось открыть Google Chrome для отправки. {}", error))?;
    log_line(
        profile_dir,
        &format!("chrome spawned force_debug={} url={}", force_debug, url),
    );
    Ok(())
}

pub fn wait_for_debug_ws(profile_dir: &Path, url: &str) -> Result<String, String> {
    let port = debug_port(profile_dir);
    let mut last_error = String::new();
    for attempt in 0..30 {
        match fetch_browser_ws(port) {
            Ok(_) => match create_page_ws(port, url).or_else(|_| fetch_first_page_ws(port)) {
                Ok(ws_url) => {
                    log_line(
                        profile_dir,
                        &format!("page websocket ready after {} attempts", attempt + 1),
                    );
                    return Ok(ws_url);
                }
                Err(error) => {
                    last_error = error;
                }
            },
            Err(error) => {
                last_error = error;
            }
        }
        thread::sleep(Duration::from_millis(500));
    }

    log_line(
        profile_dir,
        &format!("page websocket failed: {}", last_error),
    );
    Err(format!(
        "Chrome Debug Protocol запустился нестабильно: {}. Приложение уже перезапустило Chrome этого профиля, но не смогло подключиться к debug-вкладке.",
        last_error
    ))
}

pub fn log_line(profile_dir: &Path, message: &str) {
    let Some(app_root) = app_root_from_profile(profile_dir) else {
        return;
    };
    let logs_dir = app_root.join("logs");
    let _ = fs::create_dir_all(&logs_dir);
    let log_path = logs_dir.join("worker.log");
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or(0);
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log_path) {
        let _ = writeln!(file, "{} {}", seconds, message);
    }
}

fn close_profile_chrome(profile_dir: &Path, force: bool) {
    #[cfg(target_os = "macos")]
    {
        let signal = if force { "-KILL" } else { "-TERM" };
        log_line(profile_dir, &format!("pkill {} profile chrome", signal));
        let status = Command::new("/usr/bin/pkill")
            .args([signal, "-f", &profile_dir.display().to_string()])
            .status();
        log_line(profile_dir, &format!("pkill result {:?}", status));
    }
}

fn wait_for_debug_shutdown(profile_dir: &Path, port: u16) {
    for _ in 0..20 {
        if fetch_browser_ws(port).is_err() && !profile_chrome_running(profile_dir) {
            log_line(profile_dir, "debug port is closed");
            return;
        }
        thread::sleep(Duration::from_millis(250));
    }
    log_line(profile_dir, "profile chrome still alive after TERM wait");
    close_profile_chrome(profile_dir, true);
    for _ in 0..20 {
        if fetch_browser_ws(port).is_err() && !profile_chrome_running(profile_dir) {
            log_line(profile_dir, "profile chrome killed");
            return;
        }
        thread::sleep(Duration::from_millis(250));
    }
    log_line(profile_dir, "profile chrome still alive after KILL wait");
}

fn profile_chrome_running(profile_dir: &Path) -> bool {
    #[cfg(target_os = "macos")]
    {
        return Command::new("/usr/bin/pgrep")
            .args(["-f", &profile_dir.display().to_string()])
            .status()
            .map(|status| status.success())
            .unwrap_or(false);
    }

    #[allow(unreachable_code)]
    false
}

fn wait_for_browser_ws(profile_dir: &Path, port: u16) -> Result<(), String> {
    let mut last_error = String::new();
    for attempt in 0..40 {
        match fetch_browser_ws(port) {
            Ok(_) => {
                log_line(
                    profile_dir,
                    &format!("debug port ready after {} attempts", attempt + 1),
                );
                return Ok(());
            }
            Err(error) => {
                last_error = error;
                thread::sleep(Duration::from_millis(500));
            }
        }
    }
    log_line(profile_dir, &format!("debug port failed: {}", last_error));
    Err(format!(
        "Chrome Debug Protocol не запустился: {}. Приложение перезапустило Chrome этого профиля, но порт {} не ответил.",
        last_error, port
    ))
}

fn fetch_browser_ws(port: u16) -> Result<String, String> {
    let body = http_request(port, "GET", "/json/version")?;
    let value: Value = serde_json::from_str(&body).map_err(|error| error.to_string())?;
    value
        .get("webSocketDebuggerUrl")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "Chrome browser debug socket не найден".to_string())
}

fn create_page_ws(port: u16, url: &str) -> Result<String, String> {
    let body = http_request(port, "PUT", &format!("/json/new?{}", encode_path_query(url)))?;
    let value: Value = serde_json::from_str(&body).map_err(|error| error.to_string())?;
    value
        .get("webSocketDebuggerUrl")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "Chrome не создал debug-вкладку".to_string())
}

fn fetch_first_page_ws(port: u16) -> Result<String, String> {
    let body = http_request(port, "GET", "/json")?;
    let pages: Vec<Value> = serde_json::from_str(&body).map_err(|error| error.to_string())?;
    pages
        .iter()
        .find_map(|page| {
            page.get("webSocketDebuggerUrl")?
                .as_str()
                .map(str::to_string)
        })
        .ok_or_else(|| "Chrome debug page не найден".to_string())
}

fn http_request(port: u16, method: &str, path: &str) -> Result<String, String> {
    let mut stream =
        TcpStream::connect(("127.0.0.1", port)).map_err(|error| error.to_string())?;
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(4)))
        .map_err(|error| error.to_string())?;
    stream
        .write_all(
            format!(
                "{} {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
                method, path, port
            )
            .as_bytes(),
        )
        .map_err(|error| error.to_string())?;
    let mut response = Vec::new();
    let mut buffer = [0_u8; 4096];
    loop {
        match stream.read(&mut buffer) {
            Ok(0) => break,
            Ok(size) => {
                response.extend_from_slice(&buffer[..size]);
                if response_body_is_complete(&response) {
                    break;
                }
            }
            Err(error)
                if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut)
                    && response_body_is_complete(&response) =>
            {
                break;
            }
            Err(error) => return Err(error.to_string()),
        }
    }

    let response = String::from_utf8_lossy(&response);
    let (headers, body) = response
        .split_once("\r\n\r\n")
        .ok_or_else(|| "Chrome вернул пустой debug-ответ".to_string())?;
    if !headers.contains(" 200 ") {
        return Err(format!(
            "Chrome debug HTTP error: {}",
            headers.lines().next().unwrap_or(headers)
        ));
    }
    Ok(body.to_string())
}

fn response_body_is_complete(response: &[u8]) -> bool {
    let Some(header_end) = find_header_end(response) else {
        return false;
    };
    let headers = String::from_utf8_lossy(&response[..header_end]);
    let content_length = headers.lines().find_map(|line| {
        let (name, value) = line.split_once(':')?;
        if name.eq_ignore_ascii_case("content-length") {
            return value.trim().parse::<usize>().ok();
        }
        None
    });
    match content_length {
        Some(length) => response.len() >= header_end + 4 + length,
        None => response.len() > header_end + 4,
    }
}

fn find_header_end(response: &[u8]) -> Option<usize> {
    response.windows(4).position(|window| window == b"\r\n\r\n")
}

fn encode_path_query(value: &str) -> String {
    value
        .bytes()
        .flat_map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                vec![byte as char]
            }
            _ => format!("%{byte:02X}").chars().collect(),
        })
        .collect()
}

fn app_root_from_profile(profile_dir: &Path) -> Option<PathBuf> {
    profile_dir.parent()?.parent().map(Path::to_path_buf)
}

fn debug_port(profile_dir: &Path) -> u16 {
    let hash = profile_dir
        .to_string_lossy()
        .bytes()
        .fold(0_u16, |state, byte| state.wrapping_mul(31).wrapping_add(byte as u16));
    DEBUG_PORT_BASE + (hash % 900)
}

pub struct CdpClient {
    socket: tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>,
    next_id: i64,
}

impl CdpClient {
    pub fn connect(ws_url: &str) -> Result<Self, String> {
        let (mut socket, _) = connect(ws_url).map_err(|error| error.to_string())?;
        if let MaybeTlsStream::Plain(stream) = socket.get_mut() {
            stream
                .set_read_timeout(Some(Duration::from_secs(12)))
                .map_err(|error| error.to_string())?;
            stream
                .set_write_timeout(Some(Duration::from_secs(12)))
                .map_err(|error| error.to_string())?;
        }
        Ok(Self { socket, next_id: 1 })
    }

    pub fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        self.socket
            .send(Message::Text(
                json!({ "id": id, "method": method, "params": params }).to_string(),
            ))
            .map_err(|error| error.to_string())?;

        loop {
            let message = self.socket.read().map_err(|error| error.to_string())?;
            let Message::Text(text) = message else {
                continue;
            };
            let value: Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
            if value.get("id").and_then(Value::as_i64) == Some(id) {
                if let Some(error) = value.get("error") {
                    return Err(error.to_string());
                }
                return Ok(value.get("result").cloned().unwrap_or(Value::Null));
            }
        }
    }

    pub fn eval_bool(&mut self, expression: &str) -> Result<bool, String> {
        let result = self.call(
            "Runtime.evaluate",
            json!({ "expression": expression, "awaitPromise": true, "returnByValue": true }),
        )?;
        Ok(result
            .get("result")
            .and_then(|item| item.get("value"))
            .and_then(Value::as_bool)
            .unwrap_or(false))
    }
}
