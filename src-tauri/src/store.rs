//! 本地持久化 — 一个 JSON 文件存全部数据（集合 / 环境 / 历史）。
//! 放 app_data_dir/pulse-data.json，明文可读可备份。

use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn data_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("取数据目录失败: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    Ok(dir.join("pulse-data.json"))
}

#[tauri::command(async)]
pub fn store_load(app: AppHandle) -> Result<String, String> {
    let p = data_file(&app)?;
    if !p.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(&p).map_err(|e| format!("读取数据文件失败: {e}"))
}

#[tauri::command(async)]
pub fn store_save(app: AppHandle, data: String) -> Result<(), String> {
    let p = data_file(&app)?;
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, &data).map_err(|e| format!("写临时文件失败: {e}"))?;
    fs::rename(&tmp, &p).map_err(|e| format!("替换数据文件失败: {e}"))?;
    Ok(())
}

#[tauri::command(async)]
pub fn data_file_path(app: AppHandle) -> Result<String, String> {
    let p = data_file(&app)?;
    Ok(p.to_string_lossy().to_string())
}

/// 导入 / 导出用：读写任意文本文件（路径来自系统文件对话框）
#[tauri::command(async)]
pub fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("读取文件失败: {e}"))
}

#[tauri::command(async)]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("写文件失败: {e}"))
}
