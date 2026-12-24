use crate::DiskError;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

#[cfg(windows)]
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
#[cfg(windows)]
use std::os::windows::io::AsRawHandle;

#[cfg(windows)]
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
#[cfg(windows)]
const FILE_SHARE_ALL: u32 = 1 | 2 | 4; // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE

static TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Única decisão sobre link simbólico e junction.
pub fn is_reparse_point(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

pub fn path_is_safe_non_reparse(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => !is_reparse_point(&meta),
        Err(_) => false,
    }
}

pub fn validate_component(comp: &str) -> Result<(), DiskError> {
    if comp.is_empty()
        || comp == "."
        || comp == ".."
        || comp.contains('/')
        || comp.contains('\\')
        || comp.contains('\0')
        || comp.contains(':')
    {
        return Err(DiskError::PathTraversal);
    }
    Ok(())
}

pub fn validate_root_dir(root: &Path) -> Result<PathBuf, DiskError> {
    let meta = fs::symlink_metadata(root).map_err(map_io_err)?;
    if is_reparse_point(&meta) {
        return Err(DiskError::SymlinkRejected);
    }
    if !meta.is_dir() {
        return Err(DiskError::SourceNotFound);
    }
    let canon = fs::canonicalize(root).map_err(map_io_err)?;
    let canon_meta = fs::symlink_metadata(&canon).map_err(map_io_err)?;
    if is_reparse_point(&canon_meta) {
        return Err(DiskError::SymlinkRejected);
    }
    if !canon_meta.is_dir() {
        return Err(DiskError::SourceNotFound);
    }
    Ok(canon)
}

pub fn resolve_safe_path(
    root: &Path,
    rel_components: &[&str],
) -> Result<(PathBuf, PathBuf), DiskError> {
    let canon_root = validate_root_dir(root)?;
    let mut current = canon_root.clone();

    for comp in rel_components {
        validate_component(comp)?;
        current.push(comp);
        let meta = fs::symlink_metadata(&current).map_err(map_io_err)?;
        if is_reparse_point(&meta) {
            return Err(DiskError::SymlinkRejected);
        }
    }

    let canon_target = fs::canonicalize(&current).map_err(map_io_err)?;
    if !canon_target.starts_with(&canon_root) {
        return Err(DiskError::PathTraversal);
    }

    Ok((canon_root, canon_target))
}

pub fn open_shared_read_checked(canon_root: &Path, canon_target: &Path) -> Result<File, DiskError> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        opts.share_mode(FILE_SHARE_ALL);
    }
    let file = opts.open(canon_target).map_err(map_io_err)?;
    let meta = file.metadata().map_err(map_io_err)?;
    if !meta.is_file() {
        return Err(DiskError::InvalidFile);
    }

    #[cfg(windows)]
    verify_handle_within_root(&file, canon_root)?;
    #[cfg(not(windows))]
    let _ = canon_root;

    Ok(file)
}

#[cfg(windows)]
fn verify_handle_within_root(file: &File, canon_root: &Path) -> Result<(), DiskError> {
    use windows_sys::Win32::Storage::FileSystem::{GetFinalPathNameByHandleW, VOLUME_NAME_DOS};

    let handle = file.as_raw_handle();
    let mut buf = vec![0u16; 1024];
    let len = unsafe {
        GetFinalPathNameByHandleW(handle, buf.as_mut_ptr(), buf.len() as u32, VOLUME_NAME_DOS)
    };
    if len == 0 {
        return Err(DiskError::Io);
    }
    if (len as usize) >= buf.len() {
        buf.resize((len as usize) + 1, 0);
        let len2 = unsafe {
            GetFinalPathNameByHandleW(handle, buf.as_mut_ptr(), buf.len() as u32, VOLUME_NAME_DOS)
        };
        if len2 == 0 || (len2 as usize) >= buf.len() {
            return Err(DiskError::Io);
        }
        buf.truncate(len2 as usize);
    } else {
        buf.truncate(len as usize);
    }

    let final_path = PathBuf::from(String::from_utf16_lossy(&buf));
    if !final_path.starts_with(canon_root) {
        return Err(DiskError::PathTraversal);
    }
    Ok(())
}

pub fn file_identity(file: &File) -> Result<(u32, u64, u64, u64), DiskError> {
    let meta = file.metadata().map_err(map_io_err)?;
    let modified_ms = system_time_to_ms(meta.modified().ok());

    #[cfg(windows)]
    {
        use windows_sys::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
        };
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
        if ok == 0 {
            return Err(DiskError::Io);
        }
        let vol = info.dwVolumeSerialNumber;
        let index = ((info.nFileIndexHigh as u64) << 32) | (info.nFileIndexLow as u64);
        let size = ((info.nFileSizeHigh as u64) << 32) | (info.nFileSizeLow as u64);
        Ok((vol, index, size, modified_ms))
    }

    #[cfg(not(windows))]
    {
        Ok((0, 0, meta.len(), modified_ms))
    }
}

/// Quantos nomes (hard links) o arquivo aberto tem no disco.
pub fn hard_links(file: &File) -> std::io::Result<u64> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
        };
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(info.nNumberOfLinks.into())
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::fs::MetadataExt as _;
        Ok(file.metadata()?.nlink())
    }
}

pub fn system_time_to_ms(st: Option<std::time::SystemTime>) -> u64 {
    st.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), DiskError> {
    let parent = path.parent().ok_or(DiskError::InvalidInput)?;
    fs::create_dir_all(parent).map_err(|_| DiskError::Io)?;

    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("enxame");
    let tmp_path = parent.join(format!(".{file_name}.tmp.{pid}.{seq}"));

    let write_res = (|| -> Result<(), DiskError> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|_| DiskError::Io)?;
        f.write_all(bytes).map_err(|_| DiskError::Io)?;
        f.sync_all().map_err(|_| DiskError::Io)?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if fs::rename(&tmp_path, path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err(DiskError::Io);
    }
    Ok(())
}

pub fn map_io_err(err: std::io::Error) -> DiskError {
    match err.kind() {
        ErrorKind::NotFound => DiskError::SourceNotFound,
        _ => DiskError::Io,
    }
}
