mod highlight;
mod http;
mod mock;
mod store;
mod ws;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            http::send_request,
            store::store_load,
            store::store_save,
            store::data_file_path,
            http::oauth2_token,
            http::oauth2_auth_code,
            http::check_update,
            http::open_external,
            mock::mock_start,
            mock::mock_stop,
            mock::mock_status,
            ws::ws_connect,
            ws::ws_send,
            ws::ws_poll,
            ws::ws_close,
            store::read_text_file,
            store::write_text_file,
            highlight::json_highlight,
            highlight::json_highlight_lines,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Pulse");
}
