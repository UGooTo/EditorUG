use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

/// 等待飞书 OAuth 回调（本地 HTTP 回调），返回回调 URL 的 query 字符串（如 code=...&state=...）
#[tauri::command]
async fn feishu_oauth_wait(port: Option<u16>, timeout_secs: Option<u64>) -> Result<String, String> {
    let port = port.unwrap_or(17890);
    let timeout = Duration::from_secs(timeout_secs.unwrap_or(180));
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let listener = TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("无法启动本地回调服务（端口 {} 可能被占用）：{}", port, e))?;
        let _ = listener.set_nonblocking(true);
        let start = Instant::now();
        loop {
            if start.elapsed() > timeout {
                return Err("登录超时，请重试".into());
            }
            match listener.accept() {
                Ok((mut stream, _addr)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 8192];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let first_line = req.lines().next().unwrap_or("");
                    let path = first_line.split_whitespace().nth(1).unwrap_or("/");
                    let (path_only, query) = match path.split_once('?') {
                        Some((p, q)) => (p, q.to_string()),
                        None => (path, String::new()),
                    };
                    if path_only != "/callback" {
                        let _ = stream.write_all(
                            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        let _ = stream.flush();
                        continue;
                    }
                    let body = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>EditorUG · 飞书授权</title><style>body{margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;background:#eef3fb;color:#0b1220}.card{background:#fff;padding:36px 44px;border-radius:18px;box-shadow:0 18px 48px -24px rgba(15,23,42,.35);text-align:center}h2{margin:0 0 8px;font-size:18px}p{margin:0;color:#64748b;font-size:13px}</style></head><body><div class=\"card\"><h2>飞书授权完成</h2><p>可以关闭此页面，回到 EditorUG 继续。</p></div></body></html>";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();
                    return Ok(query);
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(e) => return Err(format!("本地回调服务异常：{}", e)),
            }
        }
    })
    .await
    .map_err(|e| format!("回调服务线程异常：{}", e))?
}

/// 用系统默认浏览器打开外部链接
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("仅支持打开 http/https 链接".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 在桌面创建/更新 EditorUG 快捷方式（Windows）
#[cfg(target_os = "windows")]
fn create_shortcut_windows() -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_path = exe.to_string_lossy().to_string();
    let work_dir = exe
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    if exe_path.to_lowercase().ends_with("\\target\\debug\\app.exe") {
        return Ok("skip-debug".into());
    }
    let esc = |s: &str| s.replace('\'', "''");
    let ps = format!(
        "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $lnk = Join-Path $desktop 'EditorUG.lnk'; $s = $ws.CreateShortcut($lnk); $s.TargetPath = '{}'; $s.WorkingDirectory = '{}'; $s.IconLocation = '{},0'; $s.Description = 'EditorUG - 公众号 AI 排版工作台'; $s.Save(); Write-Output $lnk",
        esc(&exe_path),
        esc(&work_dir),
        esc(&exe_path)
    );
    let log_path = std::env::temp_dir().join("editorug_shortcut.log");
    let output = match std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &ps])
        .creation_flags(0x08000000)
        .output()
    {
        Ok(o) => o,
        Err(e) => {
            let _ = std::fs::write(&log_path, format!("spawn error: {}", e));
            return Err(e.to_string());
        }
    };
    let _ = std::fs::write(
        &log_path,
        format!(
            "status={:?}\nstdout={}\nstderr={}\nexe={}",
            output.status.code(),
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr),
            exe_path
        ),
    );
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

#[tauri::command]
fn create_desktop_shortcut() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        create_shortcut_windows()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("当前平台不支持自动创建桌面快捷方式".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            // 启动后在桌面自动创建/更新快捷方式（仅 Windows 发布版）
            #[cfg(all(target_os = "windows", not(debug_assertions)))]
            {
                std::thread::spawn(|| {
                    let _ = create_shortcut_windows();
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            feishu_oauth_wait,
            open_external_url,
            create_desktop_shortcut
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
