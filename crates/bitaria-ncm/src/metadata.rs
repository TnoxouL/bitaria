use bitaria_protocol::TrackSummary;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::error::NcmError;

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct NcmTrackMetadata {
    pub music_id: Option<String>,
    pub music_name: String,
    pub artists: Vec<String>,
    pub album: String,
    pub album_pic_url: Option<String>,
    pub format: Option<String>,
    pub duration_ms: Option<u64>,
    pub bitrate_bps: Option<u32>,
}

impl NcmTrackMetadata {
    pub fn from_ncm_json(raw_json: &str) -> Result<Self, NcmError> {
        let value: Value = serde_json::from_str(raw_json)
            .map_err(|err| NcmError::InvalidMetadata(err.to_string()))?;
        let obj = value
            .as_object()
            .ok_or_else(|| NcmError::InvalidMetadata("metadata root is not an object".into()))?;

        let music_id = match obj.get("musicId") {
            Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
            Some(Value::Number(n)) => Some(n.to_string()),
            _ => None,
        };

        let music_name = obj
            .get("musicName")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        let mut artists = Vec::new();
        match obj.get("artist") {
            Some(Value::Array(items)) => {
                for item in items {
                    if let Some(name) = item.as_str() {
                        if !name.is_empty() {
                            artists.push(name.to_string());
                        }
                    } else if let Some(pair) = item.as_array()
                        && let Some(name) = pair.first().and_then(Value::as_str)
                        && !name.is_empty()
                    {
                        artists.push(name.to_string());
                    }
                }
            }
            Some(Value::String(single)) if !single.is_empty() => {
                artists.push(single.clone());
            }
            _ => {}
        }

        let album = obj
            .get("album")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        let album_pic_url = obj
            .get("albumPic")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let format = obj
            .get("format")
            .and_then(Value::as_str)
            .map(|s| s.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let duration_ms = obj.get("duration").and_then(Value::as_u64);
        let bitrate_bps = obj
            .get("bitrate")
            .and_then(Value::as_u64)
            .and_then(|v| u32::try_from(v).ok());

        Ok(Self {
            music_id,
            music_name,
            artists,
            album,
            album_pic_url,
            format,
            duration_ms,
            bitrate_bps,
        })
    }

    pub fn to_ncm_json(&self) -> Result<String, NcmError> {
        let artist_pairs: Vec<Value> = self.artists.iter().map(|name| json!([name, 0])).collect();

        let mut map = Map::new();
        if let Some(id) = &self.music_id {
            map.insert("musicId".to_string(), Value::String(id.clone()));
        }
        map.insert(
            "musicName".to_string(),
            Value::String(self.music_name.clone()),
        );
        map.insert("artist".to_string(), Value::Array(artist_pairs));
        map.insert("album".to_string(), Value::String(self.album.clone()));
        if let Some(pic) = &self.album_pic_url {
            map.insert("albumPic".to_string(), Value::String(pic.clone()));
        }
        if let Some(fmt) = &self.format {
            map.insert("format".to_string(), Value::String(fmt.clone()));
        }
        if let Some(duration) = self.duration_ms {
            map.insert("duration".to_string(), json!(duration));
        }
        if let Some(bitrate) = self.bitrate_bps {
            map.insert("bitrate".to_string(), json!(bitrate));
        }

        serde_json::to_string(&Value::Object(map))
            .map_err(|err| NcmError::InvalidMetadata(err.to_string()))
    }

    pub fn to_track_summary(
        &self,
        fallback_id: &str,
        provider_id: &str,
        is_cloud: bool,
    ) -> TrackSummary {
        TrackSummary {
            id: self
                .music_id
                .clone()
                .unwrap_or_else(|| fallback_id.to_string()),
            provider_id: provider_id.to_string(),
            title: self.music_name.clone(),
            artists: self.artists.clone(),
            artist_ids: Vec::new(),
            album: self.album.clone(),
            album_id: None,
            cover_url: self.album_pic_url.clone(),
            duration_ms: self.duration_ms,
            is_cloud,
            is_podcast: false,
            requires_vip: false,
        }
    }
}
