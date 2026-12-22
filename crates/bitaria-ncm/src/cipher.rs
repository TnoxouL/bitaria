use aes::Aes128;
use cipher::{BlockDecryptMut, BlockEncryptMut, KeyInit, block_padding::Pkcs7};

use crate::error::NcmError;

pub(crate) const NCM_MAGIC: &[u8; 8] = b"CTENFDAM";
pub(crate) const CORE_KEY_PREFIX: &[u8; 17] = b"neteasecloudmusic";
pub(crate) const META_RAW_PREFIX: &[u8; 22] = b"163 key(Don't modify):";
pub(crate) const META_PLAIN_PREFIX: &str = "music:";

pub(crate) const CORE_AES_KEY: [u8; 16] = [
    0x68, 0x7A, 0x48, 0x52, 0x41, 0x6D, 0x73, 0x6F, 0x35, 0x6B, 0x49, 0x6E, 0x62, 0x61, 0x78, 0x57,
];

pub(crate) const META_AES_KEY: [u8; 16] = [
    0x23, 0x31, 0x34, 0x6C, 0x6A, 0x6B, 0x5F, 0x21, 0x5C, 0x5D, 0x26, 0x30, 0x55, 0x3C, 0x27, 0x28,
];

type Aes128EcbDec = ecb::Decryptor<Aes128>;
type Aes128EcbEnc = ecb::Encryptor<Aes128>;

pub(crate) fn aes128_ecb_decrypt(key: &[u8; 16], ciphertext: &[u8]) -> Result<Vec<u8>, NcmError> {
    if ciphertext.is_empty() || !ciphertext.len().is_multiple_of(16) {
        return Err(NcmError::CipherFailure);
    }
    Aes128EcbDec::new(key.into())
        .decrypt_padded_vec_mut::<Pkcs7>(ciphertext)
        .map_err(|_| NcmError::CipherFailure)
}

pub(crate) fn aes128_ecb_encrypt(key: &[u8; 16], plaintext: &[u8]) -> Vec<u8> {
    Aes128EcbEnc::new(key.into()).encrypt_padded_vec_mut::<Pkcs7>(plaintext)
}

pub(crate) fn build_rc4_stream_lut(rc4_key: &[u8]) -> Result<[u8; 256], NcmError> {
    if rc4_key.is_empty() {
        return Err(NcmError::EmptyRc4Key);
    }
    let mut s_box = [0u8; 256];
    for (idx, slot) in s_box.iter_mut().enumerate() {
        *slot = idx as u8;
    }
    let mut j: usize = 0;
    for i in 0..256 {
        j = (j + usize::from(s_box[i]) + usize::from(rc4_key[i % rc4_key.len()])) & 0xFF;
        s_box.swap(i, j);
    }
    let mut stream_lut = [0u8; 256];
    for (k, out) in stream_lut.iter_mut().enumerate() {
        let idx1 = (k + 1) & 0xFF;
        let a = usize::from(s_box[idx1]);
        let b = usize::from(s_box[(idx1 + a) & 0xFF]);
        *out = s_box[(a + b) & 0xFF];
    }
    Ok(stream_lut)
}

pub(crate) fn xor_stream_at_offset(stream_lut: &[u8; 256], start_offset: u64, buf: &mut [u8]) {
    let base = (start_offset as usize) & 0xFF;
    for (idx, byte) in buf.iter_mut().enumerate() {
        *byte ^= stream_lut[base.wrapping_add(idx) & 0xFF];
    }
}

pub(crate) fn sniff_audio_extension(head: &[u8], fallback_meta_format: Option<&str>) -> String {
    if head.starts_with(b"fLaC") {
        return "flac".to_string();
    }
    if head.starts_with(b"ID3") {
        return "mp3".to_string();
    }
    if head.starts_with(b"OggS") {
        return "ogg".to_string();
    }
    if head.starts_with(b"RIFF") {
        return "wav".to_string();
    }
    if head.len() >= 8 && &head[4..8] == b"ftyp" {
        return "m4a".to_string();
    }
    if head.len() >= 2 && head[0] == 0xFF && (head[1] & 0xE0) == 0xE0 {
        return "mp3".to_string();
    }
    if let Some(fmt) = fallback_meta_format {
        let cleaned = fmt.trim().trim_start_matches('.').to_ascii_lowercase();
        if !cleaned.is_empty() && cleaned.chars().all(|c| c.is_ascii_alphanumeric()) {
            return cleaned;
        }
    }
    "bin".to_string()
}
