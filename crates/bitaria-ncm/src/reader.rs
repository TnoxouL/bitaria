use std::fs::File;
use std::io::{self, Cursor, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Arc;

use crate::cipher::xor_stream_at_offset;
use crate::container::{ParsedNcmHeader, parse_ncm_header};
use crate::error::NcmError;
use crate::metadata::NcmTrackMetadata;

#[derive(Debug)]
enum ReaderBacking {
    File { file: File, raw_pos: u64 },
    Memory(Arc<[u8]>),
}

#[derive(Debug)]
pub struct NcmStreamReader {
    header: ParsedNcmHeader,
    backing: ReaderBacking,
    pos: u64,
}

impl NcmStreamReader {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, NcmError> {
        let mut file = File::open(path)?;
        let total_len = file.metadata()?.len();
        let header = parse_ncm_header(&mut file, total_len)?;
        let raw_pos = header.audio_data_offset;
        Ok(Self {
            header,
            backing: ReaderBacking::File { file, raw_pos },
            pos: 0,
        })
    }

    pub fn from_bytes(bytes: Arc<[u8]>) -> Result<Self, NcmError> {
        let total_len = bytes.len() as u64;
        let mut cursor = Cursor::new(&bytes[..]);
        let header = parse_ncm_header(&mut cursor, total_len)?;
        Ok(Self {
            header,
            backing: ReaderBacking::Memory(bytes),
            pos: 0,
        })
    }

    pub fn metadata(&self) -> Option<&NcmTrackMetadata> {
        self.header.metadata.as_ref()
    }

    pub fn cover_art(&self) -> Option<&[u8]> {
        self.header.cover_art.as_deref()
    }

    pub fn audio_len(&self) -> u64 {
        self.header.audio_data_len
    }

    pub fn audio_offset(&self) -> u64 {
        self.header.audio_data_offset
    }

    pub fn container_format(&self) -> &str {
        &self.header.container_format
    }
}

impl Read for NcmStreamReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.pos >= self.header.audio_data_len {
            return Ok(0);
        }
        let max_len = (self.header.audio_data_len - self.pos).min(buf.len() as u64) as usize;
        let read_count = match &mut self.backing {
            ReaderBacking::File { file, raw_pos } => {
                let target_raw = self.header.audio_data_offset + self.pos;
                if *raw_pos != target_raw {
                    file.seek(SeekFrom::Start(target_raw))?;
                    *raw_pos = target_raw;
                }
                match file.read(&mut buf[..max_len]) {
                    Ok(n) => {
                        *raw_pos += n as u64;
                        n
                    }
                    Err(err) => {
                        *raw_pos = u64::MAX;
                        return Err(err);
                    }
                }
            }
            ReaderBacking::Memory(bytes) => {
                let start = (self.header.audio_data_offset + self.pos) as usize;
                buf[..max_len].copy_from_slice(&bytes[start..start + max_len]);
                max_len
            }
        };

        if read_count > 0 {
            xor_stream_at_offset(&self.header.stream_lut, self.pos, &mut buf[..read_count]);
            self.pos += read_count as u64;
        }
        Ok(read_count)
    }
}

impl Seek for NcmStreamReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let next_pos: i128 = match style {
            SeekFrom::Start(offset) => i128::from(offset),
            SeekFrom::End(delta) => i128::from(self.header.audio_data_len) + i128::from(delta),
            SeekFrom::Current(delta) => i128::from(self.pos) + i128::from(delta),
        };
        let Ok(validated) = u64::try_from(next_pos) else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "invalid seek to negative or overflowing offset",
            ));
        };
        self.pos = validated;
        Ok(self.pos)
    }
}
