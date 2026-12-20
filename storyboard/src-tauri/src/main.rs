// NiteMovie versi Tauri: server Node Papan Storyboard berjalan sebagai proses anak,
// jendela hanya menampilkan halaman lokalnya (keputusan Ay no. 23, menggantikan Electron).
// Build release di Windows tanpa jendela konsol; build debug tetap menampilkan log di konsol.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::env;
use std::ffi::OsString;
use std::fs;
use std::io;
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
#[cfg(target_os = "linux")]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::webview::{NewWindowResponse, PermissionResponse};
use tauri::window::Color;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

const WINDOW: &str = "utama";
const SERVER_START_TIMEOUT: Duration = Duration::from_secs(30);
const SERVER_STOP_TIMEOUT: Duration = Duration::from_secs(10);
const SAVE_BEFORE_CLOSE_TIMEOUT: Duration = Duration::from_secs(3);
// Data Electron/npm start tempat Ay membuat proyek "Great To Grow"; disalin sekali, tidak dipindah.
#[cfg(unix)]
const LEGACY_DATA: &str = ".copilot/jalur/film-render-topview/integrasi/storyboard/data";
// Di PC Windows Ay proyek itu ada di folder data clone repo (npm start).
#[cfg(windows)]
const LEGACY_DATA: &str = ".buzz/REPOS/film-render-topview/storyboard/data";

struct Server(Mutex<Option<Child>>);

fn main() {
    // Sebelum Tauri jalan: proses web WebKit mewarisi lingkungan ini, dan set_var hanya aman selagi satu thread.
    let appdir = env::var_os("APPIMAGE").and(env::var_os("APPDIR"));
    for (key, value) in system_gstreamer_env(appdir.as_deref().map(Path::new), Path::new(SYSTEM_GST_PLUGINS)) {
        env::set_var(key, value);
    }
    tauri::Builder::default()
        // Harus plugin pertama: instans kedua berhenti sebelum sempat menjalankan server.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window(WINDOW) {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .manage(Server(Mutex::new(None)))
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if let Some(win) = window.get_webview_window(window.label()) {
                    api.prevent_close();
                    close_after_saving(win);
                }
            }
        })
        .setup(|app| {
            let port = port();
            let origin = format!("http://localhost:{port}");
            let win = build_window(app.handle(), &origin)?;
            match start_server(app.handle(), port) {
                Ok(()) => {
                    let handle = app.handle().clone();
                    thread::spawn(move || wait_for_server(&handle, &win, port, &origin));
                }
                Err((title, message)) => show_error(&win, &title, &message),
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("NiteMovie gagal dibuka")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_server(app);
            }
        });
}

// Port harus tetap (redirect OAuth Topview terdaftar ke port ini). Nilai yang sama
// dikirim ke server supaya keduanya tidak pernah berbeda.
fn port() -> u16 {
    env::var("STORYBOARD_PORT")
        .ok()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(4317)
}

fn build_window(app: &AppHandle, origin: &str) -> tauri::Result<WebviewWindow> {
    let app_origin = Url::parse(origin).expect("origin valid").origin();
    let nav_origin = app_origin.clone();
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
        .title("NiteMovie")
        .inner_size(1440.0, 900.0)
        .min_inner_size(360.0, 320.0)
        .background_color(Color(0x0A, 0x09, 0x02, 0xFF)) // warna latar tema, supaya tidak berkedip putih
        // Navigasi hanya di halaman bawaan (memuat/galat) dan server lokal. Alamat luar
        // (login Topview, canvas) dibuka di browser bawaan; login tetap selesai karena
        // Topview kembali ke localhost:PORT/oauth/callback dan server memberi tahu jendela lewat /api/events.
        .on_navigation(move |url| {
            if is_bundled_page(url) || url.origin() == nav_origin {
                return true;
            }
            open_external(url);
            false
        })
        // Tab baru (gambar asli, canvas Topview) selalu ke browser bawaan, sama seperti versi Electron.
        .on_new_window(|url, _features| {
            open_external(&url);
            NewWindowResponse::Deny
        })
        .on_permission_request(|_webview, _kind| PermissionResponse::Deny)
        // Halaman menamai dirinya "Papan Storyboard"; judul jendela memakai nama aplikasi tanpa mengubah public/.
        .on_document_title_changed(|win, title| {
            let _ = win.set_title(&title.replace("Papan Storyboard", "NiteMovie"));
        })
        .build()
}

// Halaman bawaan (frontendDist) disajikan di tauri://localhost di Linux dan macOS, tetapi di Windows
// WebView2 memakai http://tauri.localhost. Tanpa pengecualian ini halaman memuat ikut dibuka di browser.
#[cfg(windows)]
const BUNDLED_ORIGIN: &str = "http://tauri.localhost";
#[cfg(unix)]
const BUNDLED_ORIGIN: &str = "tauri://localhost";

fn is_bundled_page(url: &Url) -> bool {
    let bundled = Url::parse(BUNDLED_ORIGIN).expect("origin bawaan valid");
    // Bukan url.origin(): tauri:// bukan skema khusus, jadi origin-nya buram dan tidak pernah sama dengan origin lain.
    // Akibatnya di Linux halaman bawaan dulu selalu dianggap alamat luar dan pesan galat tidak pernah tampil.
    url.scheme() == bundled.scheme()
        && url.host_str() == bundled.host_str()
        && url.port_or_known_default() == bundled.port_or_known_default()
}

#[cfg(windows)]
fn open_external(url: &Url) {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    // ShellExecute langsung, bukan "cmd /c start": tanpa cmd.exe, & dan ^ di URL tidak ditafsirkan shell.
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(url.as_str()));
    let code = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    } as isize;
    // Nilai 32 ke bawah berarti gagal (dokumentasi ShellExecuteW).
    if code <= 32 {
        eprintln!("Membuka {url} di browser gagal (kode {code})");
    }
}

// Pembuka alamat bawaan sistem.
#[cfg(target_os = "macos")]
const OPENER: &str = "open";
#[cfg(all(unix, not(target_os = "macos")))]
const OPENER: &str = "xdg-open";

#[cfg(unix)]
fn open_external(url: &Url) {
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    let mut cmd = Command::new(OPENER);
    cmd.arg(url.as_str()).stdin(Stdio::null());
    clean_appimage_env(&mut cmd);
    match cmd.spawn() {
        // Ditunggu di thread sendiri supaya tidak jadi proses zombie.
        Ok(mut child) => {
            thread::spawn(move || child.wait());
        }
        Err(err) => eprintln!("{OPENER} gagal untuk {url}: {err}"),
    }
}

// Variabel lingkungan dari AppRun AppImage menunjuk ke pustaka di dalam paket. Program
// sistem (node, browser) harus memakai pustaka sistemnya sendiri.
fn clean_appimage_env(cmd: &mut Command) {
    if env::var_os("APPIMAGE").is_none() {
        return;
    }
    for key in [
        "LD_LIBRARY_PATH",
        "GDK_PIXBUF_MODULE_FILE",
        "GI_TYPELIB_PATH",
        "GIO_EXTRA_MODULES",
        "GIO_MODULE_DIR",
        "GSETTINGS_SCHEMA_DIR",
        "GTK_DATA_PREFIX",
        "GTK_EXE_PREFIX",
        "GTK_IM_MODULE_FILE",
        "GTK_PATH",
        "GTK_THEME",
        "PYTHONHOME",
        "PYTHONPATH",
        "PERLLIB",
        "QT_PLUGIN_PATH",
    ] {
        cmd.env_remove(key);
    }
    if let Some(appdir) = env::var_os("APPDIR") {
        for key in ["PATH", "XDG_DATA_DIRS"] {
            if let Some(value) = env::var_os(key) {
                cmd.env(key, without_appdir(&value, Path::new(&appdir)));
            }
        }
    }
}

// AppImage dibangun tanpa plugin GStreamer (bundleMediaFramework false), tetapi AppRun tetap
// mengarahkan GStreamer ke $APPDIR/usr/lib/gstreamer-1.0 yang tidak ada, dan path bawaan libgstreamer
// di paket ikut diubah relatif. Tanpa appsink/autoaudiosink WebKitWebProcess abort begitu halaman
// memuat <audio> atau <video> (rekaman suara di layar Aset), jadi GStreamer diarahkan ke plugin sistem.
// Hanya path Arch, untuk AppImage hasil build lokal. Paket rilis dari CI membawa pluginnya sendiri
// (bundleMediaFramework di src-tauri/tauri.rilis-linux.conf.json), jadi pengalihan ini tidak aktif di sana.
const SYSTEM_GST_PLUGINS: &str = "/usr/lib/gstreamer-1.0";

fn system_gstreamer_env(appdir: Option<&Path>, system: &Path) -> Vec<(&'static str, PathBuf)> {
    let Some(appdir) = appdir else {
        return Vec::new();
    };
    if appdir.join("usr/lib/gstreamer-1.0").is_dir() || !system.is_dir() {
        return Vec::new();
    }
    let mut vars = vec![("GST_PLUGIN_SYSTEM_PATH_1_0", system.to_path_buf())];
    // Tanpa pemindai terpisah plugin dipindai di dalam proses web; plugin yang crash saat dipindai ikut mematikannya.
    let scanner = system.join("gst-plugin-scanner");
    if scanner.is_file() {
        vars.push(("GST_PLUGIN_SCANNER_1_0", scanner));
    }
    vars
}

fn without_appdir(value: &OsString, appdir: &Path) -> OsString {
    let kept: Vec<PathBuf> = env::split_paths(value).filter(|p| !p.starts_with(appdir)).collect();
    env::join_paths(kept).unwrap_or_else(|_| value.clone())
}

fn start_server(app: &AppHandle, port: u16) -> Result<(), (String, String)> {
    // Cek port sebelum server dijalankan supaya pesannya jelas. Bila program lain merebut
    // port setelah cek ini, server keluar dan wait_for_server menampilkan galat server berhenti.
    if TcpListener::bind((Ipv4Addr::LOCALHOST, port)).is_err() {
        return Err((
            "Port sedang dipakai".into(),
            format!(
                "Port {port} sudah dipakai program lain, kemungkinan NiteMovie versi Electron atau Papan Storyboard \
                 yang dijalankan dengan \"npm start\" di terminal lain.\n\nAplikasi tidak pindah port, karena alamat \
                 kembali login Topview terdaftar ke port {port}. Tutup program itu, lalu buka NiteMovie lagi. \
                 Untuk melihat siapa yang memakainya: {PORT_CHECK}{port}"
            ),
        ));
    }

    let data = data_dir().map_err(|err| ("Folder data tidak bisa disiapkan".to_string(), format!("{err}")))?;
    let app_dir = app
        .path()
        .resource_dir()
        .map(|dir| dir.join("aplikasi-node"))
        .map_err(|err| ("Berkas aplikasi tidak ditemukan".to_string(), format!("{err}")))?;
    let node = node_bin(&app_dir);

    let mut cmd = Command::new(&node);
    cmd.arg(app_dir.join("server/index.mjs"))
        .current_dir(&app_dir)
        .env("STORYBOARD_PORT", port.to_string())
        .env("STORYBOARD_DATA_DIR", &data);
    clean_appimage_env(&mut cmd);
    // Windows tidak punya SIGTERM: server berhenti rapi saat stdin ditutup (lihat stop_server).
    #[cfg(windows)]
    cmd.stdin(Stdio::piped())
        .env("STORYBOARD_STOP_ON_STDIN_END", "1")
        .creation_flags(CREATE_NO_WINDOW);
    // PR_SET_PDEATHSIG hanya ada di Linux. Di macOS ujung tulis pipa stdin dipegang NiteMovie: bila NiteMovie
    // mati mendadak sistem menutupnya, server membaca akhir stdin lalu berhenti rapi. Berhenti biasa tetap SIGTERM.
    #[cfg(all(unix, not(target_os = "linux")))]
    cmd.stdin(Stdio::piped()).env("STORYBOARD_STOP_ON_STDIN_END", "1");
    #[cfg(target_os = "linux")]
    cmd.stdin(Stdio::null());
    // Server ikut berhenti (SIGTERM, sempat menyimpan project.json) bila NiteMovie mati mendadak.
    #[cfg(target_os = "linux")]
    unsafe {
        cmd.pre_exec(|| {
            if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let child = cmd.spawn().map_err(|err| {
        (
            "Node.js tidak bisa dijalankan".to_string(),
            format!(
                "NiteMovie butuh Node.js 22 atau lebih baru ({}): {err}{NODE_HINT}",
                node.display()
            ),
        )
    })?;
    #[cfg(windows)]
    if let Err(err) = kill_with_parent(&child) {
        // Server tetap jalan; yang hilang hanya pembersihan saat NiteMovie mati mendadak.
        eprintln!("Job Object untuk server gagal: {err}");
    }
    *app.state::<Server>().0.lock().unwrap() = Some(child);
    Ok(())
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const PORT_CHECK: &str = "netstat -ano | findstr :";
#[cfg(target_os = "macos")]
const PORT_CHECK: &str = "lsof -nP -iTCP:";
#[cfg(all(unix, not(target_os = "macos")))]
const PORT_CHECK: &str = "ss -ltnp | grep ";
#[cfg(windows)]
const NODE_HINT: &str = "";
// Paket rilis membawa Node sendiri; petunjuk ini hanya muncul pada build tanpa Node bawaan.
#[cfg(unix)]
const NODE_HINT: &str = "\n\nPasang Node.js 22 atau lebih baru dari https://nodejs.org atau pengelola paket sistem.";

/// Padanan PR_SET_PDEATHSIG: server (beserta proses Claude/Codex anaknya) masuk Job Object
/// KILL_ON_JOB_CLOSE. Handle sengaja tidak pernah ditutup; Windows menutupnya saat NiteMovie
/// keluar dengan cara apa pun, dan saat itu semua proses di job ikut dimatikan.
#[cfg(windows)]
fn kill_with_parent(child: &Child) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const std::ffi::c_void,
            std::mem::size_of_val(&info) as u32,
        ) == 0
            || AssignProcessToJobObject(job, child.as_raw_handle()) == 0
        {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

fn wait_for_server(app: &AppHandle, win: &WebviewWindow, port: u16, origin: &str) {
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let started = Instant::now();
    loop {
        let exited = match app.state::<Server>().0.lock().unwrap().as_mut() {
            Some(child) => child.try_wait().ok().flatten(),
            None => return, // aplikasi sedang ditutup
        };
        if let Some(status) = exited {
            return show_error(
                win,
                "Server NiteMovie berhenti",
                &format!(
                    "Server lokal keluar sebelum siap ({status}). Bila jalan dari terminal, pesan galatnya ada di \
                     terminal itu. Penyebab yang umum: port {port} direbut program lain."
                ),
            );
        }
        if TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok() {
            let _ = win.navigate(Url::parse(origin).expect("origin valid"));
            return;
        }
        if started.elapsed() > SERVER_START_TIMEOUT {
            return show_error(
                win,
                "Server NiteMovie tidak menjawab",
                &format!(
                    "Server lokal belum mendengarkan port {port} setelah {} detik.",
                    SERVER_START_TIMEOUT.as_secs()
                ),
            );
        }
        thread::sleep(Duration::from_millis(150));
    }
}

fn show_error(win: &WebviewWindow, title: &str, message: &str) {
    eprintln!("{title}: {message}");
    let mut url = Url::parse(&format!("{BUNDLED_ORIGIN}/index.html")).expect("url halaman bawaan");
    url.query_pairs_mut()
        .append_pair("judul", title)
        .append_pair("pesan", message);
    let _ = win.navigate(url);
}

/// Halaman menunda simpan ketikan 500 ms (public/js/store.js). WebView2 Close tidak menjamin pagehide sempat
/// mengirimnya, dan RunEvent::Exit langsung menghentikan server. Jadi sisa ketikan dikirim sinkron lewat
/// saveBeforeClose dulu; jendela baru ditutup sesudah callback eval datang, saat server sudah menerima kirimannya.
fn close_after_saving(win: WebviewWindow) {
    let (saved, wait) = mpsc::channel();
    let _ = win.eval_with_callback("window.saveBeforeClose?.()", move |_| {
        let _ = saved.send(());
    });
    // Ditutup dari thread ini, bukan dari callback, supaya webview tidak ditutup di tengah event-nya sendiri.
    thread::spawn(move || {
        // Bila eval gagal atau tidak pernah dijawab, pengirimnya ikut dibuang dan penantian ini langsung selesai;
        // batas waktu untuk halaman yang macet.
        let _ = wait.recv_timeout(SAVE_BEFORE_CLOSE_TIMEOUT);
        let _ = win.destroy();
    });
}

/// SIGTERM (Windows: stdin ditutup) lalu tunggu: server menutup koneksi dan menyelesaikan tulisan project.json.
fn stop_server(app: &AppHandle) {
    let Some(mut child) = app.state::<Server>().0.lock().unwrap().take() else {
        return;
    };
    if let Ok(None) = child.try_wait() {
        #[cfg(unix)]
        unsafe {
            libc::kill(child.id() as libc::pid_t, libc::SIGTERM);
        }
        #[cfg(windows)]
        drop(child.stdin.take());
        let deadline = Instant::now() + SERVER_STOP_TIMEOUT;
        while let Ok(None) = child.try_wait() {
            if Instant::now() > deadline {
                eprintln!(
                    "Server tidak berhenti dalam {} detik, dihentikan paksa.",
                    SERVER_STOP_TIMEOUT.as_secs()
                );
                let _ = child.kill();
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
    let _ = child.wait();
}

// Node resmi yang ikut di paket (scripts/siapkan-tauri.mjs) dipakai dulu, supaya tidak
// bergantung pada Node di PC. Bila tidak ada, PATH lalu lokasi umum (PATH systemd --user
// hanya /usr/local/bin:/usr/bin; di PC Ay node ada di ~/.local/bin).
#[cfg(windows)]
fn node_bin(app_dir: &Path) -> PathBuf {
    let path = env::var_os("PATH").unwrap_or_default();
    std::iter::once(app_dir.join("node"))
        .chain(env::split_paths(&path))
        .map(|dir| dir.join("node.exe"))
        .find(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from("node.exe"))
}

#[cfg(unix)]
fn node_bin(app_dir: &Path) -> PathBuf {
    let path = env::var_os("PATH").unwrap_or_default();
    let fallbacks = home()
        .map(|h| h.join(".local/bin"))
        .into_iter()
        .chain([PathBuf::from("/usr/local/bin"), PathBuf::from("/usr/bin")]);
    std::iter::once(app_dir.join("node/bin"))
        .chain(env::split_paths(&path))
        .chain(fallbacks)
        .map(|dir| dir.join("node"))
        .find(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from("node"))
}

fn home() -> io::Result<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    env::var_os(var)
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, format!("{var} tidak diset")))
}

/// STORYBOARD_DATA_DIR bila diset, selain itu $XDG_DATA_HOME/NiteMovie (~/.local/share/NiteMovie) di Linux,
/// ~/Library/Application Support/NiteMovie di macOS, atau %APPDATA%\NiteMovie di Windows.
fn data_dir() -> io::Result<PathBuf> {
    if let Some(dir) = env::var_os("STORYBOARD_DATA_DIR").filter(|d| !d.is_empty()) {
        // Diubah jadi path absolut karena server berjalan dari folder aplikasi, bukan folder kerja ini.
        return Ok(env::current_dir()?.join(dir));
    }
    let home = home()?;
    #[cfg(target_os = "macos")]
    let base = home.join("Library/Application Support");
    #[cfg(all(unix, not(target_os = "macos")))]
    let base = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home.join(".local/share"));
    #[cfg(windows)]
    let base = env::var_os("APPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home.join("AppData/Roaming"));
    let dir = base.join("NiteMovie");
    let legacy = home.join(LEGACY_DATA);
    if is_empty_dir(&dir)? && legacy.is_dir() {
        copy_once(&legacy, &dir)?;
    } else {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        builder.mode(0o700);
        builder.recursive(true).create(&dir)?;
    }
    Ok(dir)
}

fn is_empty_dir(dir: &Path) -> io::Result<bool> {
    match fs::read_dir(dir) {
        Ok(mut entries) => Ok(entries.next().is_none()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(err) => Err(err),
    }
}

/// Salinan dibuat di folder sementara lalu di-rename, supaya salinan yang terputus
/// tidak pernah terlihat sebagai folder data yang sudah jadi. Folder lama tidak disentuh.
fn copy_once(from: &Path, to: &Path) -> io::Result<()> {
    let tmp = to.with_file_name("NiteMovie.menyalin");
    if tmp.exists() {
        // Sisa salinan yang terputus pada pembukaan sebelumnya, isinya hanya salinan.
        fs::remove_dir_all(&tmp)?;
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    copy_tree(from, &tmp)?;
    // Berisi token OAuth Topview: hanya pemilik yang boleh membaca (%APPDATA% di Windows sudah per pengguna).
    #[cfg(unix)]
    fs::set_permissions(&tmp, fs::Permissions::from_mode(0o700))?;
    fs::rename(&tmp, to)?; // folder tujuan kosong boleh ditimpa rename
    eprintln!("Data lama disalin dari {} ke {}", from.display(), to.display());
    Ok(())
}

fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target)?;
        } else {
            eprintln!(
                "Dilewati saat menyalin data (bukan berkas biasa): {}",
                entry.path().display()
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("nitemovie-uji-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn copy_once_copies_tree_and_keeps_source() {
        let root = scratch("salin");
        let from = root.join("lama");
        fs::create_dir_all(from.join("projects/pr_000000000001/images")).unwrap();
        fs::write(from.join("log.jsonl"), "a\n").unwrap();
        fs::write(from.join("projects/pr_000000000001/project.json"), "{}").unwrap();
        let to = root.join("baru/NiteMovie");
        fs::create_dir_all(&to).unwrap(); // folder kosong yang sudah ada tetap dihitung kosong

        assert!(is_empty_dir(&to).unwrap());
        copy_once(&from, &to).unwrap();

        assert_eq!(fs::read_to_string(to.join("log.jsonl")).unwrap(), "a\n");
        assert!(to.join("projects/pr_000000000001/images").is_dir());
        assert!(from.join("projects/pr_000000000001/project.json").is_file());
        assert!(!root.join("baru/NiteMovie.menyalin").exists());
        #[cfg(unix)]
        assert_eq!(fs::metadata(&to).unwrap().permissions().mode() & 0o777, 0o700);
        assert!(!is_empty_dir(&to).unwrap());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn bundled_page_is_not_external() {
        assert!(is_bundled_page(&Url::parse(&format!("{BUNDLED_ORIGIN}/index.html?judul=a")).unwrap()));
        assert!(!is_bundled_page(&Url::parse("https://www.topview.ai/").unwrap()));
        assert!(!is_bundled_page(&Url::parse("http://localhost:4317/").unwrap()));
    }

    #[test]
    fn node_bin_prefers_bundled_node() {
        let app_dir = scratch("node");
        // Tata letak dari scripts/siapkan-tauri.mjs.
        let bundled = app_dir.join(if cfg!(windows) { "node/node.exe" } else { "node/bin/node" });
        fs::create_dir_all(bundled.parent().unwrap()).unwrap();
        fs::write(&bundled, "").unwrap();
        assert_eq!(node_bin(&app_dir), bundled);
        fs::remove_dir_all(&app_dir).unwrap();
    }

    #[test]
    fn system_gstreamer_env_only_when_bundle_has_no_plugins() {
        let root = scratch("gst");
        let appdir = root.join("appdir");
        let system = root.join("sistem/gstreamer-1.0");
        fs::create_dir_all(&appdir).unwrap();
        fs::create_dir_all(&system).unwrap();
        fs::write(system.join("gst-plugin-scanner"), "").unwrap();

        assert!(system_gstreamer_env(None, &system).is_empty());
        assert_eq!(
            system_gstreamer_env(Some(&appdir), &system),
            vec![
                ("GST_PLUGIN_SYSTEM_PATH_1_0", system.clone()),
                ("GST_PLUGIN_SCANNER_1_0", system.join("gst-plugin-scanner")),
            ]
        );
        assert!(system_gstreamer_env(Some(&appdir), &root.join("tidak-ada")).is_empty());

        fs::create_dir_all(appdir.join("usr/lib/gstreamer-1.0")).unwrap(); // plugin ikut di paket
        assert!(system_gstreamer_env(Some(&appdir), &system).is_empty());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    #[cfg(unix)] // pemisah PATH ":" dan AppImage hanya ada di Linux
    fn without_appdir_drops_only_bundle_paths() {
        let value = OsString::from("/tmp/.mount_x/usr/bin:/usr/local/bin:/usr/bin");
        assert_eq!(
            without_appdir(&value, Path::new("/tmp/.mount_x")),
            OsString::from("/usr/local/bin:/usr/bin")
        );
    }
}
