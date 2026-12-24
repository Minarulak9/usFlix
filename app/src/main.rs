//! The UsFlix window and the icon next to the clock. The room itself runs in the server, which
//! this program starts, watches and ends.
#![windows_subsystem = "windows"]

mod pc;
mod server;

use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

use server::{News, Places, Server, Status};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_clipboard_manager::ClipboardExt as _;
use tauri_plugin_dialog::{DialogExt as _, MessageDialogButtons, MessageDialogKind};

/// Starts without a window, when Windows starts UsFlix by itself.
const QUIET: &str = "--quiet";

struct Items {
    status: MenuItem<Wry>,
    link: MenuItem<Wry>,
    pin: MenuItem<Wry>,
    pause: MenuItem<Wry>,
    end: MenuItem<Wry>,
}

struct Shared {
    places: Places,
    ports: (u16, u16),
    items: Items,
    server: Mutex<Option<Server>>,
    status: Mutex<Status>,
    /// Where the dashboard is, once the server runs.
    desk: Mutex<Option<Url>>,
    started: Mutex<Instant>,
    leaving: Mutex<bool>,
}

fn places(app: &AppHandle) -> Result<Places, String> {
    let program = std::env::current_exe().map_err(|e| e.to_string())?;
    let program = program.parent().ok_or("no folder")?.join("runtime");
    let data = app.path().local_data_dir().map_err(|e| e.to_string())?;
    Ok(Places {
        program,
        data: data.join("UsFlix"),
    })
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("desk") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let shared = app.state::<Shared>();
    let desk = shared.desk.lock().unwrap().clone();
    let url = match desk {
        Some(url) => WebviewUrl::External(url),
        None => WebviewUrl::App("index.html".into()),
    };
    let (port, handle) = (shared.ports.0, app.clone());
    let built = WebviewWindowBuilder::new(app, "desk", url)
        .title("UsFlix")
        .inner_size(1080.0, 820.0)
        .min_inner_size(380.0, 480.0)
        .center()
        // This window shows the dashboard and nothing else.
        .on_navigation(move |url| {
            let own = matches!(url.scheme(), "tauri" | "about")
                || url.host_str() == Some("tauri.localhost")
                || (url.host_str() == Some("127.0.0.1") && url.port() == Some(port));
            if !own {
                pc::open_in_browser(url);
            }
            own
        })
        .on_new_window(|url, _| {
            pc::open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .build();
    match built {
        Ok(window) => window.on_window_event({
            let window = window.clone();
            move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    explain_tray(&handle);
                }
            }
        }),
        Err(_) => problem(
            app,
            "Windows could not show the UsFlix window. Install “Microsoft Edge WebView2 Runtime” from Microsoft, then open UsFlix again.",
        ),
    }
}

fn problem(app: &AppHandle, text: &str) {
    let handle = app.clone();
    app.dialog()
        .message(text)
        .title("UsFlix")
        .kind(MessageDialogKind::Error)
        .show(move |_| leave(&handle));
}

/// Only the first time, because afterwards everybody knows.
fn explain_tray(app: &AppHandle) {
    let mark = app.state::<Shared>().places.data.join("tray-explained");
    if mark.exists() || std::fs::write(&mark, "").is_err() {
        return;
    }
    app.dialog()
        .message("UsFlix keeps running next to the clock, so your room stays open. Click its icon to come back. To close UsFlix completely, right-click the icon and choose Exit.")
        .title("UsFlix is still here")
        .show(|_| {});
}

fn say(app: &AppHandle, wish: &str) {
    if let Some(server) = app.state::<Shared>().server.lock().unwrap().as_ref() {
        server.say(wish);
    }
}

fn run_server(app: &AppHandle) {
    let shared = app.state::<Shared>();
    *shared.started.lock().unwrap() = Instant::now();
    let (a, b) = (app.clone(), app.clone());
    match server::start(
        &shared.places,
        shared.ports,
        move |news| heard(&a, news),
        move |well| gone(&b, well),
    ) {
        Ok(server) => *shared.server.lock().unwrap() = Some(server),
        Err(_) => problem(
            app,
            "UsFlix could not start. Some of its files are missing. Install UsFlix again.",
        ),
    }
}

fn heard(app: &AppHandle, news: News) {
    let shared = app.state::<Shared>();
    match news {
        News::Ready(desk) => {
            let Ok(url) = Url::parse(&desk) else { return };
            let first = shared.desk.lock().unwrap().replace(url.clone()).is_none();
            // After a restart the page is still there and finds the server by itself.
            if let (true, Some(window)) = (first, app.get_webview_window("desk")) {
                let _ = window.navigate(url);
            }
        }
        News::Status(now) => update(app, now),
        News::Link(text) if !text.is_empty() => {
            let _ = app.clipboard().write_text(text);
        }
        News::Pin(text) if !text.is_empty() => app
            .dialog()
            .message(format!("The PIN of your room is {text}"))
            .title("UsFlix")
            .show(|_| {}),
        News::Open(text) => {
            if let Ok(url) = Url::parse(&text) {
                pc::open_in_browser(&url);
            }
        }
        News::Gifs => pc::open_folder(&shared.places.data.join("gifs")),
        News::Link(_) | News::Pin(_) => {}
    }
}

fn update(app: &AppHandle, now: Status) {
    let handle = app.clone();
    // The menu and the wish to stay awake both belong to the main thread.
    let _ = app.run_on_main_thread(move || {
        let shared = handle.state::<Shared>();
        let Items {
            status,
            link,
            pin,
            pause,
            end,
        } = &shared.items;
        let text = server::describe(&now);
        let _ = status.set_text(&text);
        for (item, on) in [
            (link, now.open),
            (pin, now.open),
            (pause, now.sharing),
            (end, now.open),
        ] {
            let _ = item.set_enabled(on);
        }
        if let Some(tray) = handle.tray_by_id("usflix") {
            let _ = tray.set_tooltip(Some(format!("UsFlix\n{text}")));
        }
        pc::stay_awake(now.open || now.watching);
        *shared.status.lock().unwrap() = now;
    });
}

/// The server ended. On purpose, UsFlix ends too. After a crash it starts again, always without
/// an open room, and gives up when that does not help.
fn gone(app: &AppHandle, well: bool) {
    let shared = app.state::<Shared>();
    if *shared.leaving.lock().unwrap() {
        return;
    }
    update(app, Status::default());
    if well {
        return leave(app);
    }
    if shared.started.lock().unwrap().elapsed() < Duration::from_secs(20) {
        return problem(app, "UsFlix stopped and could not start again. Restart the PC. If that does not help, install UsFlix again. Your saved places stay.");
    }
    run_server(app);
}

/// Ends everything, and does not wait forever for it.
fn leave(app: &AppHandle) {
    let shared = app.state::<Shared>();
    if std::mem::replace(&mut *shared.leaving.lock().unwrap(), true) {
        return;
    }
    let (app, server) = (app.clone(), shared.server.lock().unwrap().take());
    std::thread::spawn(move || {
        if let Some(server) = server {
            server.say("quit");
            // Time for telling the guests, and for closing the public address.
            std::thread::sleep(Duration::from_millis(900));
            server.let_go();
            server.kill();
        }
        app.exit(0);
    });
}

fn sure(
    app: &AppHandle,
    title: &str,
    text: &str,
    yes: &str,
    run: impl FnOnce(&AppHandle) + Send + 'static,
) {
    let handle = app.clone();
    app.dialog()
        .message(text)
        .title(title)
        .buttons(MessageDialogButtons::OkCancelCustom(
            yes.into(),
            "Cancel".into(),
        ))
        .show(move |ok| {
            if ok {
                run(&handle)
            }
        });
}

fn chosen(app: &AppHandle, id: &str) {
    match id {
        "show" => show(app),
        "link" | "pin" | "pause" => say(app, id),
        "end" => sure(
            app,
            "End the room?",
            "The movie stops for everybody, and the link and PIN stop working.",
            "End the room",
            |app| say(app, "end"),
        ),
        "auto" => {
            let auto = app.autolaunch();
            let on = auto.is_enabled().unwrap_or(false);
            let _ = if on { auto.disable() } else { auto.enable() };
            if let Some(item) = app.menu_auto() {
                let _ = item.set_checked(auto.is_enabled().unwrap_or(false));
            }
        }
        "exit" => {
            let status = app.state::<Shared>().status.lock().unwrap().clone();
            if status.open || status.people > 0 {
                sure(
                    app,
                    "Exit UsFlix?",
                    "This ends the room. The movie stops for everybody, and the link and PIN stop working.",
                    "Exit",
                    leave,
                )
            } else {
                leave(app)
            }
        }
        _ => {}
    }
}

struct Auto(CheckMenuItem<Wry>);
trait MenuAuto {
    fn menu_auto(&self) -> Option<CheckMenuItem<Wry>>;
}
impl MenuAuto for AppHandle {
    fn menu_auto(&self) -> Option<CheckMenuItem<Wry>> {
        self.try_state::<Auto>().map(|a| a.0.clone())
    }
}

fn set_up(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let places = places(app)?;
    std::fs::create_dir_all(&places.data)?;
    let item = |id: &str, text: &str, on: bool| MenuItem::with_id(app, id, text, on, None::<&str>);
    let items = Items {
        status: item("status", &server::describe(&Status::default()), false)?,
        link: item("link", "Copy guest link", false)?,
        pin: item("pin", "Show PIN", false)?,
        pause: item("pause", "Pause downloads", false)?,
        end: item("end", "End the room…", false)?,
    };
    let on = app.autolaunch().is_enabled().unwrap_or(false);
    let auto = CheckMenuItem::with_id(app, "auto", "Start with Windows", true, on, None::<&str>)?;
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &items.status,
            &line()?,
            &item("show", "Open dashboard", true)?,
            &items.link,
            &items.pin,
            &items.pause,
            &items.end,
            &line()?,
            &auto,
            &item("exit", "Exit", true)?,
        ],
    )?;
    app.manage(Auto(auto));
    let mut tray = TrayIconBuilder::with_id("usflix")
        .tooltip("UsFlix")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| chosen(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle())
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(Shared {
        places,
        ports: server::free_ports(),
        items,
        server: Mutex::default(),
        status: Mutex::default(),
        desk: Mutex::default(),
        started: Mutex::new(Instant::now()),
        leaving: Mutex::default(),
    });
    if !std::env::args().any(|a| a == QUIET) {
        show(app);
    }
    run_server(app);
    Ok(())
}

fn main() {
    pc::own_children();
    tauri::Builder::default()
        // First, so that a second copy stops before it touches anything.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args([QUIET])
                .app_name("UsFlix")
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| set_up(app.handle()))
        .run(tauri::generate_context!())
        .expect("UsFlix could not start");
}
