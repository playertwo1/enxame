use crate::models::{AppError, Prefs};
use enxame_disk::security::atomic_write;
use std::fs;
use std::path::Path;

const PREFS_FILE: &str = "prefs.json";

pub fn load_prefs(app_data_dir: &Path) -> Prefs {
    let path = app_data_dir.join(PREFS_FILE);
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<Prefs>(&raw).unwrap_or_default(),
        Err(_) => Prefs::default(),
    }
}

pub fn save_prefs(app_data_dir: &Path, prefs: &Prefs) -> Result<(), AppError> {
    let path = app_data_dir.join(PREFS_FILE);
    let json = serde_json::to_vec_pretty(prefs).map_err(|_| AppError::InvalidInput)?;
    atomic_write(&path, &json).map_err(AppError::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(name: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-prefs-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn corrupted_prefs_falls_back_to_default() {
        let dir = make_temp_dir("corrupt");
        fs::write(dir.join(PREFS_FILE), "{ invalid json !!!").unwrap();
        let loaded = load_prefs(&dir);
        assert_eq!(loaded, Prefs::default());

        // Invalid enum value also falls back safely
        fs::write(
            dir.join(PREFS_FILE),
            r#"{"motion":"warp","notifications":false,"notifyKinds":[],"compact":"auto","lastRun":null,"readAlerts":[]}"#,
        )
        .unwrap();
        let loaded2 = load_prefs(&dir);
        assert_eq!(loaded2, Prefs::default());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_and_reload_prefs_atomically() {
        let dir = make_temp_dir("roundtrip");
        let prefs = Prefs {
            notifications: false,
            read_alerts: vec!["a1".into(), "a2".into()],
            ..Prefs::default()
        };
        save_prefs(&dir, &prefs).unwrap();

        let loaded = load_prefs(&dir);
        assert_eq!(loaded, prefs);
        let _ = fs::remove_dir_all(&dir);
    }
}
