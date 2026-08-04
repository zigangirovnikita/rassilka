use serde_json::json;
use std::path::Path;
use std::thread;
use std::time::Duration;

use crate::chrome_debug::{log_line, start_automation_chrome, wait_for_debug_ws, CdpClient};
use crate::models::QueueTask;

pub fn send_message(profile_dir: &Path, task: &QueueTask) -> Result<(), String> {
    log_line(
        profile_dir,
        &format!("start task {} {}", task.id, task.profile_url),
    );
    start_automation_chrome(profile_dir, &task.profile_url)?;
    let ws_url = wait_for_debug_ws(profile_dir, &task.profile_url)?;
    log_line(profile_dir, "cdp websocket ready");
    let mut client = CdpClient::connect(&ws_url)?;
    client.call("Page.enable", json!({}))?;
    client.call("Runtime.enable", json!({}))?;
    client.call("Page.navigate", json!({ "url": task.profile_url }))?;
    thread::sleep(Duration::from_secs(5));

    let clicked = client.eval_bool(CLICK_MESSAGE_BUTTON)?;
    if !clicked {
        log_line(profile_dir, "message button not found");
        return Err("Кнопка сообщения отсутствует или Instagram не дал открыть диалог".to_string());
    }
    log_line(profile_dir, "message dialog requested");

    thread::sleep(Duration::from_secs(2));
    let focused = client.eval_bool(FOCUS_MESSAGE_INPUT)?;
    if !focused {
        log_line(profile_dir, "message input not found");
        return Err("Поле ввода сообщения не найдено".to_string());
    }
    client.call("Input.insertText", json!({ "text": task.message_text }))?;
    thread::sleep(Duration::from_millis(500));
    let inserted = client.eval_bool(CHECK_MESSAGE_READY)?;
    if !inserted {
        log_line(profile_dir, "message text not accepted");
        return Err("Текст не появился в поле ввода сообщения".to_string());
    }
    log_line(profile_dir, "message inserted");

    thread::sleep(Duration::from_millis(700));
    let sent = client.eval_bool(CLICK_SEND_BUTTON)?;
    if !sent {
        log_line(profile_dir, "send button not found");
        return Err("Кнопка отправки сообщения не появилась".to_string());
    }
    log_line(profile_dir, "send button clicked");
    thread::sleep(Duration::from_secs(2));
    if !client.eval_bool(CHECK_SENT_ACCEPTED)? {
        log_line(profile_dir, "send confirmation failed");
        return Err("Instagram не подтвердил отправку сообщения".to_string());
    }
    Ok(())
}

const CLICK_MESSAGE_BUTTON: &str = r#"
(async () => {
  const existingComposer = [...document.querySelectorAll('[contenteditable="true"], div[role="textbox"]')]
    .find((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 80 && box.height > 10 && box.y > window.innerHeight * 0.45;
    });
  if (existingComposer) return true;

  for (let attempt = 0; attempt < 40; attempt++) {
    const elements = [...document.querySelectorAll('button, div[role="button"], a[role="button"]')];
    const target = elements.find((el) => {
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const aria = (el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const box = el.getBoundingClientRect();
      const visible = box.width > 80 && box.height > 24 && box.y > 120 && box.y < window.innerHeight * 0.75;
      return visible && (
        text === 'отправить сообщение'
        || text === 'message'
        || text === 'send message'
        || aria === 'отправить сообщение'
        || aria === 'message'
        || aria === 'send message'
      );
    });
    if (target) {
      target.scrollIntoView({ block: 'center', inline: 'center' });
      target.click();
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
})()
"#;

const FOCUS_MESSAGE_INPUT: &str = r#"
(async () => {
  let field = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const fields = [...document.querySelectorAll('[contenteditable="true"], textarea, div[role="textbox"]')];
    field = fields.find((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 80 && box.height > 10 && box.y > window.innerHeight * 0.45;
    });
    if (field) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!field) return false;

  field.focus();
  if (field.tagName === 'TEXTAREA') {
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(field);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('delete', false, null);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  field.focus();
  return document.activeElement === field || field.contains(document.activeElement);
})()
"#;

const CHECK_MESSAGE_READY: &str = r#"
(async () => {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim();
  const hasSendButton = () => [...document.querySelectorAll('button, div[role="button"]')].some((el) => {
    const text = normalize(el.innerText || el.textContent).toLowerCase();
    const aria = normalize(el.getAttribute('aria-label')).toLowerCase();
    const box = el.getBoundingClientRect();
    return box.width > 20
      && box.height > 20
      && box.y > window.innerHeight * 0.45
      && box.x > window.innerWidth * 0.45
      && (
        aria === 'отправить'
        || aria === 'send'
        || text === 'send'
        || text === 'отправить'
        || el.querySelector('svg')
      );
  });
  for (let attempt = 0; attempt < 20; attempt++) {
    const fields = [...document.querySelectorAll('[contenteditable="true"], textarea, div[role="textbox"]')];
    const field = fields.find((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 80 && box.height > 10 && box.y > window.innerHeight * 0.45;
    });
    const currentText = normalize(field?.value || field?.innerText || field?.textContent);
    if (hasSendButton() || currentText.length > 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
})()
"#;

const CLICK_SEND_BUTTON: &str = r#"
(async () => {
  for (let attempt = 0; attempt < 30; attempt++) {
    const buttons = [...document.querySelectorAll('button, div[role="button"]')];
    const exact = buttons.find((el) => {
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const aria = (el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const box = el.getBoundingClientRect();
      return box.width > 20
        && box.height > 20
        && box.y > window.innerHeight * 0.45
        && box.x > window.innerWidth * 0.45
        && (aria === 'отправить' || aria === 'send' || text === 'send' || text === 'отправить');
    });
    const send = exact || buttons
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ el, box }) => box.width > 20
        && box.height > 20
        && box.y > window.innerHeight * 0.55
        && box.x > window.innerWidth * 0.45
        && el.querySelector('svg'))
      .sort((a, b) => b.box.x - a.box.x)[0]?.el;
    if (send) {
      send.click();
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
})()
"#;

const CHECK_SENT_ACCEPTED: &str = r#"
(async () => {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim();
  const visibleSendButtons = () => [...document.querySelectorAll('button, div[role="button"]')].filter((el) => {
    const text = normalize(el.innerText || el.textContent).toLowerCase();
    const aria = normalize(el.getAttribute('aria-label')).toLowerCase();
    const box = el.getBoundingClientRect();
    return box.width > 20
      && box.height > 20
      && box.y > window.innerHeight * 0.45
      && box.x > window.innerWidth * 0.45
      && (aria === 'отправить' || aria === 'send' || text === 'send' || text === 'отправить');
  });
  for (let attempt = 0; attempt < 20; attempt++) {
    const fields = [...document.querySelectorAll('[contenteditable="true"], textarea, div[role="textbox"]')];
    const field = fields.find((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 80 && box.height > 10 && box.y > window.innerHeight * 0.45;
    });
    const currentText = normalize(field?.value || field?.innerText || field?.textContent);
    if (!currentText && visibleSendButtons().length === 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
})()
"#;
