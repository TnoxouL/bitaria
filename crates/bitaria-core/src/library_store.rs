use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use bitaria_protocol::{TrackSummary, format_resource_key};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::error::CoreError;

const CURRENT_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderRecord {
    pub provider_id: String,
    pub display_name: String,
    pub is_primary: bool,
    pub enabled: bool,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CrossSourcePlaylistRecord {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub cover_url: Option<String>,
    pub track_count: u32,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginTrackLink {
    pub plugin_id: String,
    pub group_key: String,
    pub track_key: String,
    pub role: String,
    pub score: f64,
    pub updated_at_ms: i64,
}

pub struct LibraryStore {
    conn: Mutex<Connection>,
}

fn now_unix_ms() -> i64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    i64::try_from(millis).unwrap_or(i64::MAX)
}

fn map_sql_err(err: rusqlite::Error) -> CoreError {
    CoreError::Storage(format!("library sqlite error: {err}"))
}

fn validate_plugin_id(plugin_id: &str) -> Result<&str, CoreError> {
    let trimmed = plugin_id.trim();
    if trimmed.is_empty() {
        return Err(CoreError::Storage(
            "plugin_id must not be empty".to_string(),
        ));
    }
    Ok(trimmed)
}

impl LibraryStore {
    pub fn open(path: &Path) -> Result<Self, CoreError> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|err| {
                CoreError::Storage(format!("create library db dir failed: {err}"))
            })?;
        }
        let conn = Connection::open(path).map_err(map_sql_err)?;
        Self::init_connection(conn, true)
    }

    pub fn open_in_memory() -> Result<Self, CoreError> {
        let conn = Connection::open_in_memory().map_err(map_sql_err)?;
        Self::init_connection(conn, false)
    }

    fn init_connection(conn: Connection, enable_wal: bool) -> Result<Self, CoreError> {
        let pragmas = if enable_wal {
            "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;\
             PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"
        } else {
            "PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"
        };
        conn.execute_batch(pragmas).map_err(map_sql_err)?;
        migrate_schema(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn schema_version(&self) -> Result<u32, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let raw: Option<String> = conn
            .query_row(
                "SELECT value FROM schema_meta WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(map_sql_err)?;
        Ok(raw.and_then(|s| s.parse::<u32>().ok()).unwrap_or(0))
    }

    pub fn journal_mode(&self) -> Result<String, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.query_row("PRAGMA journal_mode;", [], |row| row.get(0))
            .map_err(map_sql_err)
    }

    pub fn upsert_provider(
        &self,
        provider_id: &str,
        display_name: &str,
        is_primary: bool,
        enabled: bool,
    ) -> Result<(), CoreError> {
        let pid = provider_id.trim();
        if pid.is_empty() {
            return Err(CoreError::Storage(
                "provider_id must not be empty".to_string(),
            ));
        }
        let now = now_unix_ms();
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        if is_primary {
            conn.execute("UPDATE providers SET is_primary = 0", [])
                .map_err(map_sql_err)?;
        }
        conn.execute(
            "INSERT INTO providers (provider_id, display_name, is_primary, enabled, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(provider_id) DO UPDATE SET
               display_name = excluded.display_name,
               is_primary = excluded.is_primary,
               enabled = excluded.enabled,
               updated_at_ms = excluded.updated_at_ms",
            params![
                pid,
                display_name,
                i32::from(is_primary),
                i32::from(enabled),
                now
            ],
        )
        .map_err(map_sql_err)?;
        Ok(())
    }

    pub fn list_providers(&self) -> Result<Vec<ProviderRecord>, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let mut stmt = conn
            .prepare(
                "SELECT provider_id, display_name, is_primary, enabled, updated_at_ms
                 FROM providers
                 ORDER BY is_primary DESC, provider_id ASC",
            )
            .map_err(map_sql_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(ProviderRecord {
                    provider_id: row.get(0)?,
                    display_name: row.get(1)?,
                    is_primary: row.get::<_, i32>(2)? != 0,
                    enabled: row.get::<_, i32>(3)? != 0,
                    updated_at_ms: row.get(4)?,
                })
            })
            .map_err(map_sql_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql_err)
    }

    pub fn upsert_track(&self, track: &TrackSummary) -> Result<String, CoreError> {
        let key = format_resource_key(&track.provider_id, &track.id);
        let artists_json = serde_json::to_string(&track.artists)
            .map_err(|err| CoreError::Storage(err.to_string()))?;
        let payload_json =
            serde_json::to_string(track).map_err(|err| CoreError::Storage(err.to_string()))?;
        let now = now_unix_ms();
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "INSERT INTO tracks
             (track_key, provider_id, native_id, title, artists_json, album, duration_ms, payload_json, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(track_key) DO UPDATE SET
               title = excluded.title,
               artists_json = excluded.artists_json,
               album = excluded.album,
               duration_ms = excluded.duration_ms,
               payload_json = excluded.payload_json,
               updated_at_ms = excluded.updated_at_ms",
            params![
                key,
                track.provider_id,
                track.id,
                track.title,
                artists_json,
                track.album,
                track.duration_ms.map(|d| d as i64),
                payload_json,
                now
            ],
        )
        .map_err(map_sql_err)?;
        Ok(key)
    }

    pub fn get_track(&self, track_key: &str) -> Result<Option<TrackSummary>, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM tracks WHERE track_key = ?1",
                params![track_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(map_sql_err)?;
        match raw {
            Some(json) => serde_json::from_str(&json)
                .map(Some)
                .map_err(|err| CoreError::Storage(err.to_string())),
            None => Ok(None),
        }
    }

    pub fn create_playlist(
        &self,
        id: &str,
        title: &str,
        description: Option<&str>,
        cover_url: Option<&str>,
    ) -> Result<CrossSourcePlaylistRecord, CoreError> {
        let now = now_unix_ms();
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "INSERT INTO playlists (id, title, description, cover_url, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, title, description, cover_url, now, now],
        )
        .map_err(map_sql_err)?;
        Ok(CrossSourcePlaylistRecord {
            id: id.to_string(),
            title: title.to_string(),
            description: description.map(ToOwned::to_owned),
            cover_url: cover_url.map(ToOwned::to_owned),
            track_count: 0,
            created_at_ms: now,
            updated_at_ms: now,
        })
    }

    pub fn list_playlists(&self) -> Result<Vec<CrossSourcePlaylistRecord>, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.title, p.description, p.cover_url, COUNT(i.track_key),
                        p.created_at_ms, p.updated_at_ms
                 FROM playlists p
                 LEFT JOIN playlist_items i ON p.id = i.playlist_id
                 GROUP BY p.id
                 ORDER BY p.updated_at_ms DESC, p.id ASC",
            )
            .map_err(map_sql_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(CrossSourcePlaylistRecord {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    description: row.get(2)?,
                    cover_url: row.get(3)?,
                    track_count: row.get::<_, i64>(4)? as u32,
                    created_at_ms: row.get(5)?,
                    updated_at_ms: row.get(6)?,
                })
            })
            .map_err(map_sql_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql_err)
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<bool, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let affected = conn
            .execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])
            .map_err(map_sql_err)?;
        Ok(affected > 0)
    }

    pub fn set_playlist_tracks(
        &self,
        playlist_id: &str,
        tracks: &[TrackSummary],
    ) -> Result<(), CoreError> {
        let now = now_unix_ms();
        let mut conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let tx = conn.transaction().map_err(map_sql_err)?;
        tx.execute(
            "DELETE FROM playlist_items WHERE playlist_id = ?1",
            params![playlist_id],
        )
        .map_err(map_sql_err)?;
        for (idx, track) in tracks.iter().enumerate() {
            let key = format_resource_key(&track.provider_id, &track.id);
            let artists_json = serde_json::to_string(&track.artists)
                .map_err(|err| CoreError::Storage(err.to_string()))?;
            let payload_json =
                serde_json::to_string(track).map_err(|err| CoreError::Storage(err.to_string()))?;
            tx.execute(
                "INSERT INTO tracks
                 (track_key, provider_id, native_id, title, artists_json, album,
                  duration_ms, payload_json, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(track_key) DO UPDATE SET
                   title = excluded.title,
                   artists_json = excluded.artists_json,
                   album = excluded.album,
                   duration_ms = excluded.duration_ms,
                   payload_json = excluded.payload_json,
                   updated_at_ms = excluded.updated_at_ms",
                params![
                    key,
                    track.provider_id,
                    track.id,
                    track.title,
                    artists_json,
                    track.album,
                    track.duration_ms.map(|d| d as i64),
                    payload_json,
                    now
                ],
            )
            .map_err(map_sql_err)?;
            tx.execute(
                "INSERT INTO playlist_items (playlist_id, position, track_key, added_at_ms)
                 VALUES (?1, ?2, ?3, ?4)",
                params![playlist_id, idx as i64, key, now],
            )
            .map_err(map_sql_err)?;
        }
        tx.execute(
            "UPDATE playlists SET updated_at_ms = ?1 WHERE id = ?2",
            params![now, playlist_id],
        )
        .map_err(map_sql_err)?;
        tx.commit().map_err(map_sql_err)
    }

    pub fn get_playlist_tracks(&self, playlist_id: &str) -> Result<Vec<TrackSummary>, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let mut stmt = conn
            .prepare(
                "SELECT t.payload_json
                 FROM playlist_items i
                 INNER JOIN tracks t ON i.track_key = t.track_key
                 WHERE i.playlist_id = ?1
                 ORDER BY i.position ASC",
            )
            .map_err(map_sql_err)?;
        let rows = stmt
            .query_map(params![playlist_id], |row| row.get::<_, String>(0))
            .map_err(map_sql_err)?;
        let mut out = Vec::new();
        for row in rows {
            let json = row.map_err(map_sql_err)?;
            let track: TrackSummary =
                serde_json::from_str(&json).map_err(|err| CoreError::Storage(err.to_string()))?;
            out.push(track);
        }
        Ok(out)
    }

    pub fn plugin_kv_set(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
        value_json: &str,
        ttl_ms: Option<u64>,
    ) -> Result<(), CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let now = now_unix_ms();
        let expires_at =
            ttl_ms.map(|ttl| now.saturating_add(i64::try_from(ttl).unwrap_or(i64::MAX)));
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "INSERT INTO plugin_kv (plugin_id, namespace, key, value_json, expires_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(plugin_id, namespace, key) DO UPDATE SET
               value_json = excluded.value_json,
               expires_at_ms = excluded.expires_at_ms,
               updated_at_ms = excluded.updated_at_ms",
            params![pid, namespace, key, value_json, expires_at, now],
        )
        .map_err(map_sql_err)?;
        Ok(())
    }

    pub fn plugin_kv_get(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
    ) -> Result<Option<String>, CoreError> {
        self.plugin_kv_get_at(plugin_id, namespace, key, now_unix_ms())
    }

    pub fn plugin_kv_get_at(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
        now_ms: i64,
    ) -> Result<Option<String>, CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let row: Option<(String, Option<i64>)> = conn
            .query_row(
                "SELECT value_json, expires_at_ms
                 FROM plugin_kv
                 WHERE plugin_id = ?1 AND namespace = ?2 AND key = ?3",
                params![pid, namespace, key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(map_sql_err)?;
        match row {
            Some((_, Some(exp))) if exp <= now_ms => {
                let _ = conn.execute(
                    "DELETE FROM plugin_kv WHERE plugin_id = ?1 AND namespace = ?2 AND key = ?3",
                    params![pid, namespace, key],
                );
                Ok(None)
            }
            Some((val, _)) => Ok(Some(val)),
            None => Ok(None),
        }
    }

    pub fn plugin_kv_delete(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
    ) -> Result<bool, CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let affected = conn
            .execute(
                "DELETE FROM plugin_kv WHERE plugin_id = ?1 AND namespace = ?2 AND key = ?3",
                params![pid, namespace, key],
            )
            .map_err(map_sql_err)?;
        Ok(affected > 0)
    }

    pub fn plugin_kv_purge_expired(&self, now_ms: i64) -> Result<usize, CoreError> {
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "DELETE FROM plugin_kv WHERE expires_at_ms IS NOT NULL AND expires_at_ms <= ?1",
            params![now_ms],
        )
        .map_err(map_sql_err)
    }

    pub fn plugin_link_upsert(
        &self,
        plugin_id: &str,
        group_key: &str,
        track_key: &str,
        role: &str,
        score: f64,
    ) -> Result<(), CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let now = now_unix_ms();
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "INSERT INTO plugin_track_links (plugin_id, group_key, track_key, role, score, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(plugin_id, group_key, track_key) DO UPDATE SET
               role = excluded.role,
               score = excluded.score,
               updated_at_ms = excluded.updated_at_ms",
            params![pid, group_key, track_key, role, score, now],
        )
        .map_err(map_sql_err)?;
        Ok(())
    }

    pub fn plugin_links_by_group(
        &self,
        plugin_id: &str,
        group_key: &str,
    ) -> Result<Vec<PluginTrackLink>, CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let mut stmt = conn
            .prepare(
                "SELECT plugin_id, group_key, track_key, role, score, updated_at_ms
                 FROM plugin_track_links
                 WHERE plugin_id = ?1 AND group_key = ?2
                 ORDER BY score DESC, track_key ASC",
            )
            .map_err(map_sql_err)?;
        let rows = stmt
            .query_map(params![pid, group_key], |row| {
                Ok(PluginTrackLink {
                    plugin_id: row.get(0)?,
                    group_key: row.get(1)?,
                    track_key: row.get(2)?,
                    role: row.get(3)?,
                    score: row.get(4)?,
                    updated_at_ms: row.get(5)?,
                })
            })
            .map_err(map_sql_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql_err)
    }

    pub fn plugin_links_by_track(
        &self,
        plugin_id: &str,
        track_key: &str,
    ) -> Result<Vec<PluginTrackLink>, CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        let mut stmt = conn
            .prepare(
                "SELECT plugin_id, group_key, track_key, role, score, updated_at_ms
                 FROM plugin_track_links
                 WHERE plugin_id = ?1 AND track_key = ?2
                 ORDER BY score DESC, group_key ASC",
            )
            .map_err(map_sql_err)?;
        let rows = stmt
            .query_map(params![pid, track_key], |row| {
                Ok(PluginTrackLink {
                    plugin_id: row.get(0)?,
                    group_key: row.get(1)?,
                    track_key: row.get(2)?,
                    role: row.get(3)?,
                    score: row.get(4)?,
                    updated_at_ms: row.get(5)?,
                })
            })
            .map_err(map_sql_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql_err)
    }

    pub fn plugin_link_delete_group(
        &self,
        plugin_id: &str,
        group_key: &str,
    ) -> Result<usize, CoreError> {
        let pid = validate_plugin_id(plugin_id)?;
        let conn = self.conn.lock().unwrap_or_else(|p| p.into_inner());
        conn.execute(
            "DELETE FROM plugin_track_links WHERE plugin_id = ?1 AND group_key = ?2",
            params![pid, group_key],
        )
        .map_err(map_sql_err)
    }
}

fn migrate_schema(conn: &Connection) -> Result<(), CoreError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_meta (
             key TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );",
    )
    .map_err(map_sql_err)?;

    let current: u32 = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_version'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(map_sql_err)?
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(0);

    if current < 1 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS providers (
                 provider_id TEXT PRIMARY KEY,
                 display_name TEXT NOT NULL,
                 is_primary INTEGER NOT NULL DEFAULT 0,
                 enabled INTEGER NOT NULL DEFAULT 1,
                 updated_at_ms INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS tracks (
                 track_key TEXT PRIMARY KEY,
                 provider_id TEXT NOT NULL,
                 native_id TEXT NOT NULL,
                 title TEXT NOT NULL,
                 artists_json TEXT NOT NULL,
                 album TEXT NOT NULL,
                 duration_ms INTEGER,
                 payload_json TEXT NOT NULL,
                 updated_at_ms INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_tracks_provider ON tracks(provider_id);
             CREATE TABLE IF NOT EXISTS playlists (
                 id TEXT PRIMARY KEY,
                 title TEXT NOT NULL,
                 description TEXT,
                 cover_url TEXT,
                 created_at_ms INTEGER NOT NULL,
                 updated_at_ms INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS playlist_items (
                 playlist_id TEXT NOT NULL,
                 position INTEGER NOT NULL,
                 track_key TEXT NOT NULL,
                 added_at_ms INTEGER NOT NULL,
                 PRIMARY KEY (playlist_id, position),
                 FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
             );
             CREATE TABLE IF NOT EXISTS plugin_kv (
                 plugin_id TEXT NOT NULL,
                 namespace TEXT NOT NULL,
                 key TEXT NOT NULL,
                 value_json TEXT NOT NULL,
                 expires_at_ms INTEGER,
                 updated_at_ms INTEGER NOT NULL,
                 PRIMARY KEY (plugin_id, namespace, key)
             );
             CREATE INDEX IF NOT EXISTS idx_plugin_kv_expires ON plugin_kv(expires_at_ms);
             CREATE TABLE IF NOT EXISTS plugin_track_links (
                 plugin_id TEXT NOT NULL,
                 group_key TEXT NOT NULL,
                 track_key TEXT NOT NULL,
                 role TEXT NOT NULL,
                 score REAL NOT NULL DEFAULT 0.0,
                 updated_at_ms INTEGER NOT NULL,
                 PRIMARY KEY (plugin_id, group_key, track_key)
             );
             CREATE INDEX IF NOT EXISTS idx_plugin_links_group ON plugin_track_links(plugin_id, group_key);
             CREATE INDEX IF NOT EXISTS idx_plugin_links_track ON plugin_track_links(plugin_id, track_key);",
        )
        .map_err(map_sql_err)?;

        conn.execute(
            "INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![CURRENT_SCHEMA_VERSION.to_string()],
        )
        .map_err(map_sql_err)?;
    }

    Ok(())
}
