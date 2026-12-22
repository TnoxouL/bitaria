use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;

use crate::cipher::{
    CORE_AES_KEY, CORE_KEY_PREFIX, META_AES_KEY, META_PLAIN_PREFIX, META_RAW_PREFIX, NCM_MAGIC,
    aes128_ecb_decrypt, aes128_ecb_encrypt, build_rc4_stream_lut, sniff_audio_extension,
    xor_stream_at_offset,
};
use crate::error::NcmError;
use crate::metadata::NcmTrackMetadata;

const MAX_KEY_PAYLOAD_LEN: usize = 64 * 1024;
const MAX_META_PAYLOAD_LEN: usize = 2 * 1024 * 1024;
const MAX_COVER_PAYLOAD_LEN: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone)]
pub(crate) struct ParsedNcmHeader {
    pub stream_lut: [u8; 256],
    pub metadata: Option<NcmTrackMetadata>,
    pub cover_art: Option<Arc<[u8]>>,
    pub audio_data_offset: u64,
    pub audio_data_len: u64,
    pub container_format: String,
}

#[derive(Debug, Clone)]
pub struct NcmPackageSpec<'a> {
    pub rc4_key: &'a [u8],
    pub metadata: Option<&'a NcmTrackMetadata>,
    pub cover_art: Option<&'a [u8]>,
    pub cover_frame_padding: usize,
    pub audio_bytes: &'a [u8],
}

pub fn has_ncm_magic(bytes: &[u8]) -> bool {
    bytes.starts_with(NCM_MAGIC)
}

pub fn is_ncm_path(path: impl AsRef<Path>) -> bool {
    path.as_ref()
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ncm"))
}

fn read_u32_le<R: Read>(reader: &mut R) -> Result<u32, NcmError> {
    let mut buf = [0u8; 4];
    reader.read_exact(&mut buf)?;
    Ok(u32::from_le_bytes(buf))
}

pub(crate) fn parse_ncm_header<R: Read + Seek>(
    reader: &mut R,
    total_len: u64,
) -> Result<ParsedNcmHeader, NcmError> {
    reader.seek(SeekFrom::Start(0))?;

    let mut magic = [0u8; 8];
    if reader.read_exact(&mut magic).is_err() || &magic != NCM_MAGIC {
        return Err(NcmError::InvalidMagic);
    }

    let mut reserved = [0u8; 2];
    reader.read_exact(&mut reserved)?;

    let key_len = read_u32_le(reader)? as usize;
    let mut cursor: u64 = 8 + 2 + 4;
    if key_len == 0 || key_len > MAX_KEY_PAYLOAD_LEN || cursor + (key_len as u64) > total_len {
        return Err(NcmError::MalformedContainer("invalid key block length"));
    }

    let mut key_cipher = vec![0u8; key_len];
    reader.read_exact(&mut key_cipher)?;
    cursor += key_len as u64;
    for byte in &mut key_cipher {
        *byte ^= 0x64;
    }

    let key_plain = aes128_ecb_decrypt(&CORE_AES_KEY, &key_cipher)?;
    let Some(rc4_key) = key_plain.strip_prefix(CORE_KEY_PREFIX) else {
        return Err(NcmError::InvalidKeyPrefix);
    };
    let stream_lut = build_rc4_stream_lut(rc4_key)?;

    if cursor + 4 > total_len {
        return Err(NcmError::MalformedContainer("missing metadata length"));
    }
    let meta_len = read_u32_le(reader)? as usize;
    cursor += 4;
    if meta_len > MAX_META_PAYLOAD_LEN || cursor + (meta_len as u64) > total_len {
        return Err(NcmError::MalformedContainer(
            "invalid metadata block length",
        ));
    }

    let metadata = if meta_len > 0 {
        let mut meta_buf = vec![0u8; meta_len];
        reader.read_exact(&mut meta_buf)?;
        cursor += meta_len as u64;
        for byte in &mut meta_buf {
            *byte ^= 0x63;
        }
        let Some(b64_part) = meta_buf.strip_prefix(META_RAW_PREFIX) else {
            return Err(NcmError::InvalidMetadata(
                "missing 163 key metadata prefix".to_string(),
            ));
        };
        let meta_cipher = BASE64_STANDARD
            .decode(b64_part)
            .map_err(|err| NcmError::InvalidMetadata(err.to_string()))?;
        let meta_plain = aes128_ecb_decrypt(&META_AES_KEY, &meta_cipher)?;
        let meta_str = std::str::from_utf8(&meta_plain)
            .map_err(|err| NcmError::InvalidMetadata(err.to_string()))?;
        let json_str = meta_str.strip_prefix(META_PLAIN_PREFIX).ok_or_else(|| {
            NcmError::InvalidMetadata("missing music: metadata prefix".to_string())
        })?;
        Some(NcmTrackMetadata::from_ncm_json(json_str)?)
    } else {
        None
    };

    if cursor + 5 + 4 + 4 > total_len {
        return Err(NcmError::MalformedContainer(
            "truncated CRC or image header",
        ));
    }
    let mut crc_and_reserved = [0u8; 5];
    reader.read_exact(&mut crc_and_reserved)?;
    let cover_frame_len = read_u32_le(reader)? as usize;
    let image_len = read_u32_le(reader)? as usize;
    cursor += 13;

    let effective_frame_len = cover_frame_len.max(image_len);
    if effective_frame_len > MAX_COVER_PAYLOAD_LEN
        || cursor + (effective_frame_len as u64) > total_len
    {
        return Err(NcmError::MalformedContainer("invalid cover image length"));
    }

    let cover_art = if image_len > 0 {
        let mut cover = vec![0u8; image_len];
        reader.read_exact(&mut cover)?;
        Some(Arc::<[u8]>::from(cover))
    } else {
        None
    };
    let audio_data_offset = cursor + (effective_frame_len as u64);
    if effective_frame_len > image_len {
        reader.seek(SeekFrom::Start(audio_data_offset))?;
    }
    let audio_data_len = total_len - audio_data_offset;

    let probe_len = (audio_data_len.min(12)) as usize;
    let mut probe = [0u8; 12];
    if probe_len > 0 {
        reader.read_exact(&mut probe[..probe_len])?;
        xor_stream_at_offset(&stream_lut, 0, &mut probe[..probe_len]);
        reader.seek(SeekFrom::Start(audio_data_offset))?;
    }

    let fallback_fmt = metadata.as_ref().and_then(|m| m.format.as_deref());
    let container_format = sniff_audio_extension(&probe[..probe_len], fallback_fmt);

    Ok(ParsedNcmHeader {
        stream_lut,
        metadata,
        cover_art,
        audio_data_offset,
        audio_data_len,
        container_format,
    })
}

pub fn pack_ncm_container(spec: &NcmPackageSpec<'_>) -> Result<Vec<u8>, NcmError> {
    let stream_lut = build_rc4_stream_lut(spec.rc4_key)?;

    let mut key_plain = Vec::with_capacity(CORE_KEY_PREFIX.len() + spec.rc4_key.len());
    key_plain.extend_from_slice(CORE_KEY_PREFIX);
    key_plain.extend_from_slice(spec.rc4_key);
    let mut key_cipher = aes128_ecb_encrypt(&CORE_AES_KEY, &key_plain);
    for byte in &mut key_cipher {
        *byte ^= 0x64;
    }

    let meta_block = if let Some(meta) = spec.metadata {
        let json_str = meta.to_ncm_json()?;
        let mut plain = String::with_capacity(META_PLAIN_PREFIX.len() + json_str.len());
        plain.push_str(META_PLAIN_PREFIX);
        plain.push_str(&json_str);
        let cipher = aes128_ecb_encrypt(&META_AES_KEY, plain.as_bytes());
        let encoded = BASE64_STANDARD.encode(&cipher);
        let mut raw = Vec::with_capacity(META_RAW_PREFIX.len() + encoded.len());
        raw.extend_from_slice(META_RAW_PREFIX);
        raw.extend_from_slice(encoded.as_bytes());
        for byte in &mut raw {
            *byte ^= 0x63;
        }
        raw
    } else {
        Vec::new()
    };

    let cover = spec.cover_art.unwrap_or(&[]);
    let cover_frame_total = cover
        .len()
        .checked_add(spec.cover_frame_padding)
        .ok_or(NcmError::MalformedContainer("cover frame overflow"))?;
    let key_len_u32 = u32::try_from(key_cipher.len())
        .map_err(|_| NcmError::MalformedContainer("key payload exceeds u32"))?;
    let meta_len_u32 = u32::try_from(meta_block.len())
        .map_err(|_| NcmError::MalformedContainer("metadata payload exceeds u32"))?;
    let cover_frame_u32 = u32::try_from(cover_frame_total)
        .map_err(|_| NcmError::MalformedContainer("cover frame exceeds u32"))?;
    let cover_len_u32 = u32::try_from(cover.len())
        .map_err(|_| NcmError::MalformedContainer("cover payload exceeds u32"))?;

    let mut out = Vec::with_capacity(
        32 + key_cipher.len() + meta_block.len() + cover_frame_total + spec.audio_bytes.len(),
    );
    out.extend_from_slice(NCM_MAGIC);
    out.extend_from_slice(&[0u8; 2]);
    out.extend_from_slice(&key_len_u32.to_le_bytes());
    out.extend_from_slice(&key_cipher);
    out.extend_from_slice(&meta_len_u32.to_le_bytes());
    out.extend_from_slice(&meta_block);
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&[0u8; 1]);
    out.extend_from_slice(&cover_frame_u32.to_le_bytes());
    out.extend_from_slice(&cover_len_u32.to_le_bytes());
    out.extend_from_slice(cover);
    if spec.cover_frame_padding > 0 {
        out.resize(out.len() + spec.cover_frame_padding, 0);
    }

    let audio_start = out.len();
    out.extend_from_slice(spec.audio_bytes);
    xor_stream_at_offset(&stream_lut, 0, &mut out[audio_start..]);

    Ok(out)
}
