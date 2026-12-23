use std::f64::consts::PI;

use bitaria_protocol::CrossfeedMode;

#[derive(Debug, Clone, Copy)]
pub struct Bs2bCrossfeed {
    mode: CrossfeedMode,
    a0_lo: f64,
    b1_lo: f64,
    a0_hi: f64,
    a1_hi: f64,
    b1_hi: f64,
    gain: f64,
    last_lo_l: f64,
    last_lo_r: f64,
    last_hi_l: f64,
    last_hi_r: f64,
    last_in_l: f64,
    last_in_r: f64,
}

impl Bs2bCrossfeed {
    pub fn new(mode: CrossfeedMode, sample_rate_hz: u32) -> Self {
        let mut instance = Self {
            mode,
            a0_lo: 0.0,
            b1_lo: 0.0,
            a0_hi: 1.0,
            a1_hi: 0.0,
            b1_hi: 0.0,
            gain: 1.0,
            last_lo_l: 0.0,
            last_lo_r: 0.0,
            last_hi_l: 0.0,
            last_hi_r: 0.0,
            last_in_l: 0.0,
            last_in_r: 0.0,
        };
        instance.configure(mode, sample_rate_hz);
        instance
    }

    pub fn configure(&mut self, mode: CrossfeedMode, sample_rate_hz: u32) {
        self.mode = mode;
        let (fcut_lo, feed_db) = match mode {
            CrossfeedMode::Off => {
                self.reset();
                return;
            }
            CrossfeedMode::Default => (700.0, 4.5),
            CrossfeedMode::ChuMoy => (700.0, 6.0),
            CrossfeedMode::JanMeier => (650.0, 9.5),
        };
        let fs = f64::from(sample_rate_hz.max(8_000));
        let g_lo = 10.0_f64.powf(-(feed_db) / 20.0);
        let g_hi = 1.0 - g_lo;
        let fcut_hi = fcut_lo * 2.0_f64.powf((feed_db - 3.0) / 6.0);

        let x_lo = (-2.0 * PI * fcut_lo / fs).exp();
        self.b1_lo = x_lo;
        self.a0_lo = g_lo * (1.0 - x_lo);

        let x_hi = (-2.0 * PI * fcut_hi / fs).exp();
        self.b1_hi = x_hi;
        self.a0_hi = 1.0 - g_hi * (1.0 - x_hi);
        self.a1_hi = -x_hi;

        self.gain = 1.0 / (1.0 - g_hi + g_lo).max(1.0);
    }

    pub fn reset(&mut self) {
        self.last_lo_l = 0.0;
        self.last_lo_r = 0.0;
        self.last_hi_l = 0.0;
        self.last_hi_r = 0.0;
        self.last_in_l = 0.0;
        self.last_in_r = 0.0;
    }

    #[inline]
    pub fn process_frame(&mut self, left: f64, right: f64) -> (f64, f64) {
        if self.mode == CrossfeedMode::Off {
            return (left, right);
        }
        let hi_l = self.a0_hi * left + self.a1_hi * self.last_in_l + self.b1_hi * self.last_hi_l;
        let hi_r = self.a0_hi * right + self.a1_hi * self.last_in_r + self.b1_hi * self.last_hi_r;
        let lo_l = self.a0_lo * left + self.b1_lo * self.last_lo_l;
        let lo_r = self.a0_lo * right + self.b1_lo * self.last_lo_r;

        self.last_in_l = left;
        self.last_in_r = right;
        self.last_hi_l = hi_l;
        self.last_hi_r = hi_r;
        self.last_lo_l = lo_l;
        self.last_lo_r = lo_r;

        ((hi_l + lo_r) * self.gain, (hi_r + lo_l) * self.gain)
    }
}
