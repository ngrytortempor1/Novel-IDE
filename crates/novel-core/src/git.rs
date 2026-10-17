use crate::{model::Workspace, storage::*};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
fn run(ws: &Workspace, pid: &str, args: &[&str]) -> Result<String> {
    let root = ws.project(pid)?;
    safe(&root, ".git")?;
    let config = safe(&root, ".git/config")?;
    if config.is_file() {
        let raw = fs::read_to_string(config).map_err(|e| e.to_string())?;
        let normalized = raw
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_lowercase();
        if ["[include", "[filter", "[credential", "[alias", "[gpg"]
            .iter()
            .any(|section| normalized.contains(section))
        {
            return Err(error("PERMISSION", "外部処理を含むGit設定は利用できません"));
        }
    }

    let hooks = safe(&root, ".novel/disabled-hooks")?;
    fs::create_dir_all(&hooks).map_err(|e| e.to_string())?;
    let mut cmd = Command::new("git");
    cmd.env_remove("NOVEL_RPC_TOKEN")
        .env_remove("NOVEL_PARENT_PID")
        .current_dir(&root)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_ATTR_NOSYSTEM", "1")
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .args([
            "-c",
            "core.fsmonitor=false",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "user.name=Novel IDE",
            "-c",
            "user.email=writer@localhost",
            "-c",
        ]);
    cmd.arg(format!("core.hooksPath={}", hooks.display()))
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let (mut child, guard) = crate::processes::spawn(&mut cmd)
        .map_err(|_| error("DEPENDENCY", "Gitが見つかりません。編集には不要です"))?;
    let out = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut b = vec![];
        out.take(1_000_001).read_to_end(&mut b).map(|_| b)
    });
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            let bytes = reader
                .join()
                .map_err(|_| error("GIT", "Git応答の読み取りを確認できません"))?
                .map_err(|_| error("GIT", "Git応答の取得に失敗しました"))?;
            if bytes.len() > 1_000_000 {
                return Err(error(
                    "LIMIT",
                    "Git応答は1 MBまでです。対象の変更を整理して再実行してください",
                ));
            }
            if !status.success() {
                return Err(error(
                    "GIT",
                    "Git操作に失敗しました。初期化・変更の有無を確認してください",
                ));
            }
            return String::from_utf8(bytes)
                .map_err(|_| error("GIT", "Git応答がUTF-8ではありません"));
        }
        if Instant::now() > deadline {
            guard.terminate();
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            return Err(error("TIMEOUT", "Git操作を中断しました"));
        }
        thread::sleep(Duration::from_millis(20));
    }
}
pub fn call(ws: &Workspace, method: &str, p: &Value) -> Result<Value> {
    let pid = text(p, "project_id")?;
    match method {
        "git.init" => {
            run(ws, &pid, &["init"])?;
            Ok(json!({"initialized":true}))
        }
        "git.status" => {
            let root = ws.project(&pid)?;
            if !safe(&root, ".git")?.is_dir() {
                return Ok(json!({"initialized":false,"changes":[]}));
            }
            let out = run(
                ws,
                &pid,
                &["status", "--porcelain=v1", "-z", "--untracked-files=normal"],
            )?;
            Ok(
                json!({"initialized":true,"changes":out.split('\0').filter(|s|!s.is_empty()).collect::<Vec<_>>()}),
            )
        }
        "git.commit" => {
            let message = text(p, "message")?;
            if message.trim().is_empty() || message.len() > 2000 {
                return Err(error("SCHEMA", "コミットメッセージが必要です"));
            }
            let root = ws.project(&pid)?;
            let mut tracked = vec!["add", "--"];
            for rel in [
                "project.toml",
                "manuscript",
                "characters",
                "worldbuilding",
                "timeline",
                "references",
                "snippets",
                "export-presets",
                ".novel/structure.json",
                ".novel/research.json",
            ] {
                if safe(&root, rel)?.exists() {
                    tracked.push(rel);
                }
            }
            run(ws, &pid, &tracked)?;
            run(ws, &pid, &["commit", "-m", &message])?;
            let oid = run(ws, &pid, &["rev-parse", "HEAD"])?;
            Ok(json!({"commit":oid.trim()}))
        }
        _ => Err(error("METHOD", "Git操作")),
    }
}
