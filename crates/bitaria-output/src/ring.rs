use std::sync::Arc;
use std::sync::atomic::{AtomicI32, AtomicU32, AtomicU64, Ordering, fence};

use bitaria_protocol::SampleBitDepth;

use crate::error::OutputError;
use crate::wire::WireStreamFormat;

pub const RING_MAGIC: u32 = 0x4441_434C;
pub const RING_VERSION: u32 = 1;
pub const RING_HEADER_BYTES: usize = 192;

#[repr(C, align(64))]
pub struct MetaLine {
    pub magic: AtomicU32,
    pub version: AtomicU32,
    pub capacity_samples: AtomicU32,
    pub channels: AtomicU32,
    pub sample_rate_hz: AtomicU32,
    pub bit_depth: AtomicU32,
    pub meta_seq: AtomicU64,
    pub reset_index: AtomicU64,
    pub _pad: [u8; 24],
}

#[repr(C, align(64))]
pub struct ProducerLine {
    pub write_index: AtomicU64,
    pub _pad: [u8; 56],
}

#[repr(C, align(64))]
pub struct ConsumerLine {
    pub read_index: AtomicU64,
    pub _pad: [u8; 56],
}

#[repr(C, align(64))]
pub struct RingHeader {
    pub meta: MetaLine,
    pub producer: ProducerLine,
    pub consumer: ConsumerLine,
}

const _: () = assert!(std::mem::size_of::<MetaLine>() == 64);
const _: () = assert!(std::mem::size_of::<ProducerLine>() == 64);
const _: () = assert!(std::mem::size_of::<ConsumerLine>() == 64);
const _: () = assert!(std::mem::size_of::<RingHeader>() == RING_HEADER_BYTES);

#[repr(C, align(64))]
#[derive(Clone, Copy)]
struct AlignedCacheLine([u8; 64]);

struct OwnedAlignedRingStorage(*mut [AlignedCacheLine]);

unsafe impl Send for OwnedAlignedRingStorage {}
unsafe impl Sync for OwnedAlignedRingStorage {}

impl Drop for OwnedAlignedRingStorage {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                drop(Box::from_raw(self.0));
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PcmReadOutcome {
    pub samples_read: usize,
    pub generation: u64,
    pub format: WireStreamFormat,
}

struct RingInner {
    base_ptr: *mut u8,
    byte_len: usize,
    capacity_samples: u32,
    _keepalive: Option<Box<dyn Send + Sync>>,
}

unsafe impl Send for RingInner {}
unsafe impl Sync for RingInner {}

#[derive(Clone)]
pub struct SharedPcmRing {
    inner: Arc<RingInner>,
}

fn validate_wire_format(format: WireStreamFormat) -> Result<(), OutputError> {
    if format.sample_rate_hz == 0 {
        return Err(OutputError::InvalidSharedRing(
            "sample_rate_hz must be non-zero".into(),
        ));
    }
    if format.channels == 0 {
        return Err(OutputError::InvalidSharedRing(
            "channels must be non-zero".into(),
        ));
    }
    Ok(())
}

fn parse_bit_depth(raw: u32) -> Result<SampleBitDepth, OutputError> {
    match raw {
        16 => Ok(SampleBitDepth::Pcm16),
        24 => Ok(SampleBitDepth::Pcm24),
        32 => Ok(SampleBitDepth::Pcm32),
        other => Err(OutputError::InvalidSharedRing(format!(
            "unsupported ring bit_depth {other}"
        ))),
    }
}

pub fn required_ring_bytes(capacity_samples: u32) -> Result<usize, OutputError> {
    if capacity_samples < 2 || !capacity_samples.is_power_of_two() {
        return Err(OutputError::InvalidRingCapacity(capacity_samples));
    }
    let slots_bytes = (capacity_samples as usize)
        .checked_mul(std::mem::size_of::<AtomicI32>())
        .ok_or_else(|| OutputError::InvalidSharedRing("ring byte size overflow".into()))?;
    RING_HEADER_BYTES
        .checked_add(slots_bytes)
        .ok_or_else(|| OutputError::InvalidSharedRing("ring byte size overflow".into()))
}

impl SharedPcmRing {
    pub fn new_owned(
        capacity_samples: u32,
        initial_format: WireStreamFormat,
    ) -> Result<Self, OutputError> {
        validate_wire_format(initial_format)?;
        let total_bytes = required_ring_bytes(capacity_samples)?;
        let line_count = total_bytes.div_ceil(64);
        let storage = vec![AlignedCacheLine([0_u8; 64]); line_count].into_boxed_slice();
        let raw_slice = Box::into_raw(storage);
        let base_ptr = (raw_slice as *mut AlignedCacheLine).cast::<u8>();

        let header = unsafe { &*base_ptr.cast::<RingHeader>() };
        header.meta.magic.store(RING_MAGIC, Ordering::Relaxed);
        header.meta.version.store(RING_VERSION, Ordering::Relaxed);
        header
            .meta
            .capacity_samples
            .store(capacity_samples, Ordering::Relaxed);
        header
            .meta
            .channels
            .store(u32::from(initial_format.channels), Ordering::Relaxed);
        header
            .meta
            .sample_rate_hz
            .store(initial_format.sample_rate_hz, Ordering::Relaxed);
        header.meta.bit_depth.store(
            u32::from(initial_format.bit_depth.bits()),
            Ordering::Relaxed,
        );
        header.meta.reset_index.store(0, Ordering::Relaxed);
        header.producer.write_index.store(0, Ordering::Relaxed);
        header.consumer.read_index.store(0, Ordering::Relaxed);
        header.meta.meta_seq.store(2, Ordering::Release);

        Ok(Self {
            inner: Arc::new(RingInner {
                base_ptr,
                byte_len: total_bytes,
                capacity_samples,
                _keepalive: Some(Box::new(OwnedAlignedRingStorage(raw_slice))),
            }),
        })
    }

    #[allow(clippy::missing_safety_doc)]
    pub unsafe fn from_raw_parts(ptr: *mut u8, len: usize) -> Result<Self, OutputError> {
        unsafe { Self::attach_raw_with_keepalive(ptr, len, None) }
    }

    #[cfg(unix)]
    pub(crate) unsafe fn initialize_raw_with_keepalive(
        ptr: *mut u8,
        len: usize,
        capacity_samples: u32,
        initial_format: WireStreamFormat,
        keepalive: Option<Box<dyn Send + Sync>>,
    ) -> Result<Self, OutputError> {
        validate_wire_format(initial_format)?;
        if ptr.is_null() {
            return Err(OutputError::InvalidSharedRing("null pointer".into()));
        }
        if !(ptr as usize).is_multiple_of(64) {
            return Err(OutputError::InvalidSharedRing(
                "shared ring base pointer must be 64-byte aligned".into(),
            ));
        }
        let needed_bytes = required_ring_bytes(capacity_samples)?;
        if len < needed_bytes {
            return Err(OutputError::InvalidSharedRing(format!(
                "mapped ring bytes {len} smaller than required {needed_bytes}"
            )));
        }

        unsafe {
            std::ptr::write_bytes(ptr, 0, needed_bytes);
        }
        let header = unsafe { &*ptr.cast::<RingHeader>() };
        header.meta.magic.store(RING_MAGIC, Ordering::Relaxed);
        header.meta.version.store(RING_VERSION, Ordering::Relaxed);
        header
            .meta
            .capacity_samples
            .store(capacity_samples, Ordering::Relaxed);
        header
            .meta
            .channels
            .store(u32::from(initial_format.channels), Ordering::Relaxed);
        header
            .meta
            .sample_rate_hz
            .store(initial_format.sample_rate_hz, Ordering::Relaxed);
        header.meta.bit_depth.store(
            u32::from(initial_format.bit_depth.bits()),
            Ordering::Relaxed,
        );
        header.meta.reset_index.store(0, Ordering::Relaxed);
        header.producer.write_index.store(0, Ordering::Relaxed);
        header.consumer.read_index.store(0, Ordering::Relaxed);
        header.meta.meta_seq.store(2, Ordering::Release);

        Ok(Self {
            inner: Arc::new(RingInner {
                base_ptr: ptr,
                byte_len: len,
                capacity_samples,
                _keepalive: keepalive,
            }),
        })
    }

    pub(crate) unsafe fn attach_raw_with_keepalive(
        ptr: *mut u8,
        len: usize,
        keepalive: Option<Box<dyn Send + Sync>>,
    ) -> Result<Self, OutputError> {
        if ptr.is_null() {
            return Err(OutputError::InvalidSharedRing("null pointer".into()));
        }
        if !(ptr as usize).is_multiple_of(64) {
            return Err(OutputError::InvalidSharedRing(
                "shared ring base pointer must be 64-byte aligned".into(),
            ));
        }
        if len < RING_HEADER_BYTES {
            return Err(OutputError::InvalidSharedRing(format!(
                "shared ring buffer too small ({len} < {RING_HEADER_BYTES})"
            )));
        }

        let header = unsafe { &*ptr.cast::<RingHeader>() };
        let magic = header.meta.magic.load(Ordering::Acquire);
        if magic != RING_MAGIC {
            return Err(OutputError::InvalidSharedRing(format!(
                "ring magic mismatch: expected 0x{RING_MAGIC:08X}, got 0x{magic:08X}"
            )));
        }
        let version = header.meta.version.load(Ordering::Acquire);
        if version != RING_VERSION {
            return Err(OutputError::InvalidSharedRing(format!(
                "ring version mismatch: expected {RING_VERSION}, got {version}"
            )));
        }
        let capacity_samples = header.meta.capacity_samples.load(Ordering::Acquire);
        let needed_bytes = required_ring_bytes(capacity_samples)?;
        if len < needed_bytes {
            return Err(OutputError::InvalidSharedRing(format!(
                "mapped ring bytes {len} smaller than required {needed_bytes}"
            )));
        }
        if header.meta.meta_seq.load(Ordering::Acquire) < 2 {
            return Err(OutputError::InvalidSharedRing(
                "shared ring metadata sequence is uninitialized".into(),
            ));
        }

        Ok(Self {
            inner: Arc::new(RingInner {
                base_ptr: ptr,
                byte_len: len,
                capacity_samples,
                _keepalive: keepalive,
            }),
        })
    }

    pub fn as_mut_ptr(&self) -> *mut u8 {
        self.inner.base_ptr
    }

    pub fn byte_len(&self) -> usize {
        self.inner.byte_len
    }

    pub fn capacity_samples(&self) -> u32 {
        self.inner.capacity_samples
    }

    pub fn header(&self) -> &RingHeader {
        unsafe { &*self.inner.base_ptr.cast::<RingHeader>() }
    }

    pub fn slots(&self) -> &[AtomicI32] {
        unsafe {
            let slot_ptr = self
                .inner
                .base_ptr
                .add(RING_HEADER_BYTES)
                .cast::<AtomicI32>();
            std::slice::from_raw_parts(slot_ptr, self.inner.capacity_samples as usize)
        }
    }

    pub fn producer(&self) -> PcmRingProducer {
        PcmRingProducer { ring: self.clone() }
    }

    pub fn consumer(&self) -> PcmRingConsumer {
        PcmRingConsumer { ring: self.clone() }
    }
}

pub struct PcmRingProducer {
    ring: SharedPcmRing,
}

impl PcmRingProducer {
    pub fn ring(&self) -> &SharedPcmRing {
        &self.ring
    }

    pub fn current_generation(&self) -> u64 {
        self.ring.header().meta.meta_seq.load(Ordering::Acquire) >> 1
    }

    pub fn reset_generation(&mut self, next_format: WireStreamFormat) -> Result<u64, OutputError> {
        validate_wire_format(next_format)?;
        let header = self.ring.header();
        let write_idx = header.producer.write_index.load(Ordering::Acquire);
        let raw_seq = header.meta.meta_seq.load(Ordering::Acquire);
        let seq = if raw_seq & 1 == 0 {
            raw_seq
        } else {
            raw_seq.wrapping_add(1)
        };

        header
            .meta
            .meta_seq
            .store(seq.wrapping_add(1), Ordering::Release);
        fence(Ordering::Release);

        header
            .meta
            .channels
            .store(u32::from(next_format.channels), Ordering::Relaxed);
        header
            .meta
            .sample_rate_hz
            .store(next_format.sample_rate_hz, Ordering::Relaxed);
        header
            .meta
            .bit_depth
            .store(u32::from(next_format.bit_depth.bits()), Ordering::Relaxed);
        header.meta.reset_index.store(write_idx, Ordering::Relaxed);

        let next_seq = seq.wrapping_add(2);
        header.meta.meta_seq.store(next_seq, Ordering::Release);
        Ok(next_seq >> 1)
    }

    pub fn write_samples(&mut self, samples: &[i32]) -> usize {
        if samples.is_empty() {
            return 0;
        }
        let header = self.ring.header();
        let slots = self.ring.slots();
        let cap = u64::from(self.ring.capacity_samples());
        let mask = (cap - 1) as usize;

        let write_idx = header.producer.write_index.load(Ordering::Relaxed);
        let read_idx = header.consumer.read_index.load(Ordering::Acquire);
        let reset_idx = header.meta.reset_index.load(Ordering::Relaxed);
        let effective_read = read_idx.max(reset_idx);

        let used = write_idx.saturating_sub(effective_read);
        if used >= cap {
            return 0;
        }

        let available = (cap - used) as usize;
        let ch = (header.meta.channels.load(Ordering::Relaxed) as usize).max(1);
        let to_write = (samples.len().min(available) / ch) * ch;
        if to_write == 0 {
            return 0;
        }
        for (offset, &sample) in samples[..to_write].iter().enumerate() {
            let slot_index = ((write_idx as usize).wrapping_add(offset)) & mask;
            slots[slot_index].store(sample, Ordering::Relaxed);
        }

        header
            .producer
            .write_index
            .store(write_idx.wrapping_add(to_write as u64), Ordering::Release);
        to_write
    }
}

pub struct PcmRingConsumer {
    ring: SharedPcmRing,
}

impl PcmRingConsumer {
    pub fn ring(&self) -> &SharedPcmRing {
        &self.ring
    }

    fn snapshot_meta(&self) -> Result<(u64, WireStreamFormat, u64), OutputError> {
        let header = self.ring.header();
        let mut spins = 0_u32;
        loop {
            let seq1 = header.meta.meta_seq.load(Ordering::Acquire);
            if seq1 < 2 {
                return Err(OutputError::InvalidSharedRing(
                    "shared ring metadata sequence is uninitialized".into(),
                ));
            }
            if seq1 & 1 != 0 {
                spins += 1;
                if spins > 1_000_000 {
                    return Err(OutputError::InvalidSharedRing(
                        "seqlock writer stalled in odd meta_seq state".into(),
                    ));
                }
                std::hint::spin_loop();
                continue;
            }

            let channels_raw = header.meta.channels.load(Ordering::Relaxed);
            let sample_rate_hz = header.meta.sample_rate_hz.load(Ordering::Relaxed);
            let bit_depth_raw = header.meta.bit_depth.load(Ordering::Relaxed);
            let reset_idx = header.meta.reset_index.load(Ordering::Relaxed);

            fence(Ordering::Acquire);
            let seq2 = header.meta.meta_seq.load(Ordering::Acquire);
            if seq1 != seq2 {
                std::hint::spin_loop();
                continue;
            }

            let channels = u16::try_from(channels_raw).map_err(|_| {
                OutputError::InvalidSharedRing(format!("invalid ring channel count {channels_raw}"))
            })?;
            let bit_depth = parse_bit_depth(bit_depth_raw)?;
            let format = WireStreamFormat {
                sample_rate_hz,
                bit_depth,
                channels,
            };
            validate_wire_format(format)?;
            return Ok((seq1, format, reset_idx));
        }
    }

    pub fn read_format(&self) -> Result<(u64, WireStreamFormat), OutputError> {
        let (seq, format, _) = self.snapshot_meta()?;
        Ok((seq >> 1, format))
    }

    pub fn read_samples(&mut self, out: &mut [i32]) -> Result<PcmReadOutcome, OutputError> {
        let header = self.ring.header();
        let slots = self.ring.slots();
        let mask = (self.ring.capacity_samples() as usize) - 1;

        loop {
            let (seq1, format, reset_idx) = self.snapshot_meta()?;
            let mut read_idx = header.consumer.read_index.load(Ordering::Relaxed);
            if read_idx < reset_idx {
                read_idx = reset_idx;
                header
                    .consumer
                    .read_index
                    .store(reset_idx, Ordering::Release);
            }

            if out.is_empty() {
                return Ok(PcmReadOutcome {
                    samples_read: 0,
                    generation: seq1 >> 1,
                    format,
                });
            }

            let write_idx = header.producer.write_index.load(Ordering::Acquire);
            if write_idx <= read_idx {
                fence(Ordering::Acquire);
                if header.meta.meta_seq.load(Ordering::Acquire) != seq1 {
                    std::hint::spin_loop();
                    continue;
                }
                return Ok(PcmReadOutcome {
                    samples_read: 0,
                    generation: seq1 >> 1,
                    format,
                });
            }

            let available = (write_idx - read_idx).min(self.ring.capacity_samples() as u64);
            let ch = usize::from(format.channels.max(1));
            let to_read = ((available as usize).min(out.len()) / ch) * ch;
            if to_read == 0 {
                fence(Ordering::Acquire);
                if header.meta.meta_seq.load(Ordering::Acquire) != seq1 {
                    std::hint::spin_loop();
                    continue;
                }
                return Ok(PcmReadOutcome {
                    samples_read: 0,
                    generation: seq1 >> 1,
                    format,
                });
            }
            for (offset, dst) in out[..to_read].iter_mut().enumerate() {
                let slot_index = ((read_idx as usize).wrapping_add(offset)) & mask;
                *dst = slots[slot_index].load(Ordering::Relaxed);
            }

            fence(Ordering::Acquire);
            if header.meta.meta_seq.load(Ordering::Acquire) != seq1 {
                std::hint::spin_loop();
                continue;
            }

            header
                .consumer
                .read_index
                .store(read_idx.wrapping_add(to_read as u64), Ordering::Release);
            return Ok(PcmReadOutcome {
                samples_read: to_read,
                generation: seq1 >> 1,
                format,
            });
        }
    }
}
