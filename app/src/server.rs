//! Runs the UsFlix server with the Node that comes with the app, and talks to it through its
//! input and output. No other program on this PC can take part in that.

use std::{
    fs,
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
};

use serde_json::Value;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Status {
    pub open: bool,
    pub people: u64,
    pub copies: u64,
    pub sharing: bool,
    pub watching: bool,
}

#[derive(Debug, PartialEq)]
pub enum News {
    Ready(String),
    Status(Status),
    Link(String),
    Pin(String),
    /// An address for the browser of this PC.
    Open(String),
    /// Show the folder with the GIFs.
    Gifs,
}

/// Everything else the server prints is meant for people and is skipped.
pub fn read(line: &str) -> Option<News> {
    let v: Value = serde_json::from_str(line).ok()?;
    let text = |name: &str| v[name].as_str().unwrap_or_default().to_owned();
    Some(match v["ev"].as_str()? {
        "ready" => News::Ready(text("desk")),
        "link" => News::Link(text("text")),
        "pin" => News::Pin(text("text")),
        "open" => News::Open(text("text")),
        "gifs" => News::Gifs,
        "status" => News::Status(Status {
            open: v["open"].as_bool()?,
            people: v["people"].as_u64()?,
            copies: v["copies"].as_u64()?,
            sharing: v["sharing"].as_bool()?,
            watching: v["watching"].as_bool()?,
        }),
        _ => return None,
    })
}

/// The first line of the tray menu.
pub fn describe(s: &Status) -> String {
    let some = |n: u64, one: &str, more: &str| match n {
        0 => String::new(),
        1 => format!(", 1 {one}"),
        n => format!(", {n} {more}"),
    };
    let room = if s.open { "Room open" } else { "No open room" };
    format!(
        "{room}{}{}",
        some(s.people, "person", "people"),
        some(s.copies, "download", "downloads")
    )
}

/// Another program may already use the usual ports. Then any two free ones do as well.
pub fn free_ports() -> (u16, u16) {
    let free = |port: u16| TcpListener::bind(("127.0.0.1", port));
    if free(4170).is_ok() && free(4171).is_ok() {
        return (4170, 4171);
    }
    let port = |l: &TcpListener| l.local_addr().map(|a| a.port()).unwrap_or(0);
    match (free(0), free(0)) {
        (Ok(a), Ok(b)) => (port(&a), port(&b)),
        _ => (4170, 4171),
    }
}

pub struct Places {
    /// The folder with node, the server and the pages. Nothing is ever written there.
    pub program: PathBuf,
    /// Everything that belongs to this Windows user.
    pub data: PathBuf,
}

impl Places {
    pub fn node(&self) -> PathBuf {
        self.program
            .join(if cfg!(windows) { "node.exe" } else { "node" })
    }
}

#[derive(Clone)]
pub struct Server {
    input: Arc<Mutex<Option<ChildStdin>>>,
    child: Arc<Mutex<Child>>,
}

impl Server {
    pub fn say(&self, wish: &str) {
        if let Some(input) = self.input.lock().unwrap().as_mut() {
            // A server that is gone is noticed elsewhere.
            let _ = writeln!(input, "{wish}").and_then(|_| input.flush());
        }
    }
    /// Closing its input ends the server, also when it no longer listens to wishes.
    pub fn let_go(&self) {
        self.input.lock().unwrap().take();
    }
    pub fn kill(&self) {
        let _ = self.child.lock().unwrap().kill();
    }
}

fn plain(path: &Path) -> PathBuf {
    // Node does not start scripts from the \\?\ form that Windows sometimes returns.
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => path.to_owned(),
    }
}

/// `heard` gets every message. `gone` is called once, with whether the server ended on purpose.
pub fn start(
    places: &Places,
    ports: (u16, u16),
    heard: impl Fn(News) + Send + 'static,
    gone: impl FnOnce(bool) + Send + 'static,
) -> std::io::Result<Server> {
    let (program, data) = (plain(&places.program), plain(&places.data));
    fs::create_dir_all(&data)?;
    let mut command = Command::new(plain(&places.node()));
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg(program.join("dist").join("server").join("main.js"))
        .current_dir(&data)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        // The reason of a crash stays on this PC, for one start only.
        .stderr(fs::File::create(data.join("last-problem.txt"))?);
    // Settings of a developer or of another program must not change this one.
    for (name, _) in std::env::vars_os() {
        let name = name.to_string_lossy().to_uppercase();
        if name.starts_with("USFLIX_") || name.starts_with("NODE_") {
            command.env_remove(name);
        }
    }
    command
        .env("USFLIX_OWNER", "1")
        .env("DESK_PORT", ports.0.to_string())
        .env("ROOM_PORT", ports.1.to_string())
        .env("USFLIX_DB", data.join("playback.sqlite"))
        .env("USFLIX_KEY_FILE", data.join("ngrok.key"))
        .env("USFLIX_GIFS", data.join("gifs"))
        .env("USFLIX_SURPRISES", data.join("surprises"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn()?;
    crate::pc::adopt(&child);
    let output = child.stdout.take().expect("piped");
    let server = Server {
        input: Arc::new(Mutex::new(child.stdin.take())),
        child: Arc::new(Mutex::new(child)),
    };
    let mine = server.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines() {
            let Ok(line) = line else { break };
            if let Some(news) = read(&line) {
                heard(news);
            }
        }
        // The output closes when the server ends, so this does not wait for long.
        let ended = mine.child.lock().unwrap().wait();
        gone(ended.is_ok_and(|code| code.success()));
    });
    Ok(server)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn understands_the_server_and_nothing_else() {
        assert_eq!(read("UsFlix is running."), None);
        assert_eq!(read("{}"), None);
        assert_eq!(read(r#"{"ev":"status","open":true}"#), None);
        assert_eq!(
            read(r#"{"ev":"ready","desk":"http://127.0.0.1:4170"}"#),
            Some(News::Ready("http://127.0.0.1:4170".into()))
        );
        let line =
            r#"{"ev":"status","open":true,"people":3,"copies":1,"sharing":true,"watching":false}"#;
        let status = Status {
            open: true,
            people: 3,
            copies: 1,
            sharing: true,
            watching: false,
        };
        assert_eq!(read(line), Some(News::Status(status.clone())));
        assert_eq!(describe(&status), "Room open, 3 people, 1 download");
        assert_eq!(describe(&Status::default()), "No open room");
    }

    #[test]
    fn finds_other_ports_when_the_usual_ones_are_taken() {
        // Fails to bind when another program has it, which is the same situation.
        let _taken = TcpListener::bind(("127.0.0.1", 4170));
        let (a, b) = free_ports();
        assert!(a != 4170 && a != 0 && b != 0 && a != b);
    }

    #[test]
    fn node_gets_ordinary_paths() {
        assert_eq!(
            plain(Path::new(r"\\?\C:\Program Files\UsFlix")),
            Path::new(r"C:\Program Files\UsFlix")
        );
        assert_eq!(
            plain(Path::new(r"\\?\UNC\pc\x")),
            Path::new(r"\\?\UNC\pc\x")
        );
    }
}
