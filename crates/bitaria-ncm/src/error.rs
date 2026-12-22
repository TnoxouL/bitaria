use thiserror::Error;

#[derive(Debug, Error)]
pub enum NcmError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid NCM magic header")]
    InvalidMagic,
    #[error("malformed NCM container: {0}")]
    MalformedContainer(&'static str),
    #[error("AES-128-ECB PKCS7 cipher failure")]
    CipherFailure,
    #[error("invalid NCM key payload prefix")]
    InvalidKeyPrefix,
    #[error("empty RC4 key material")]
    EmptyRc4Key,
    #[error("invalid NCM metadata payload: {0}")]
    InvalidMetadata(String),
}
