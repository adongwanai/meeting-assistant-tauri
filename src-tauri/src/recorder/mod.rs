use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Stream, StreamConfig, SampleFormat};
use anyhow::Result;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::thread::JoinHandle;

pub struct AudioRecorder {
    audio_buffer: Arc<Mutex<Vec<f32>>>,
    stop_signal: Arc<AtomicBool>,
    pause_signal: Arc<AtomicBool>,
    recording_thread: Option<JoinHandle<()>>,
    _stream: Option<Stream>,  // Changed to _stream to indicate it's kept for Drop
    sample_rate: u32,
    channels: u16,
    is_active: Arc<AtomicBool>,
}

impl AudioRecorder {
    pub fn new() -> Self {
        Self {
            audio_buffer: Arc::new(Mutex::new(Vec::new())),
            stop_signal: Arc::new(AtomicBool::new(false)),
            pause_signal: Arc::new(AtomicBool::new(false)),
            recording_thread: None,
            _stream: None,
            sample_rate: 44100,
            channels: 1,
            is_active: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn list_devices() -> Result<Vec<String>> {
        let host = cpal::default_host();
        let devices = host.devices()?;
        let device_names: Vec<String> = devices
            .filter_map(|d| d.name().ok())
            .collect();
        Ok(device_names)
    }

    pub fn start(&mut self) -> Result<()> {
        let host = cpal::default_host();
        let device = host.default_input_device()
            .ok_or(anyhow::anyhow!("No input device found"))?;

        let supported_config = device.default_input_config()?;
        let sample_format = supported_config.sample_format();
        let config: StreamConfig = supported_config.into();
        self.sample_rate = config.sample_rate.0;
        self.channels = config.channels;

        // Clear buffer
        self.audio_buffer.lock().unwrap().clear();
        self.stop_signal.store(false, Ordering::SeqCst);
        self.pause_signal.store(false, Ordering::SeqCst);
        self.is_active.store(true, Ordering::SeqCst);

        let audio_buffer = self.audio_buffer.clone();
        let stop_signal = self.stop_signal.clone();
        let pause_signal = self.pause_signal.clone();
        let is_active = self.is_active.clone();

        // Build the stream based on sample format
        let stream_result = match sample_format {
            SampleFormat::F32 => {
                device.build_input_stream(
                    &config.clone().into(),
                    move |data: &[f32], _: &cpal::InputCallbackInfo| {
                        // Only collect audio when not paused
                        if !pause_signal.load(Ordering::SeqCst) {
                            let mut buffer = audio_buffer.lock().unwrap();
                            buffer.extend_from_slice(data);
                        }
                    },
                    |err| eprintln!("Error in stream: {}", err),
                    None,
                )
            }
            SampleFormat::I16 => {
                device.build_input_stream(
                    &config.clone().into(),
                    move |data: &[i16], _: &cpal::InputCallbackInfo| {
                        if !pause_signal.load(Ordering::SeqCst) {
                            let mut buffer = audio_buffer.lock().unwrap();
                            for &sample in data {
                                buffer.push(sample as f32 / i16::MAX as f32);
                            }
                        }
                    },
                    |err| eprintln!("Error in stream: {}", err),
                    None,
                )
            }
            SampleFormat::U16 => {
                device.build_input_stream(
                    &config.clone().into(),
                    move |data: &[u16], _: &cpal::InputCallbackInfo| {
                        if !pause_signal.load(Ordering::SeqCst) {
                            let mut buffer = audio_buffer.lock().unwrap();
                            for &sample in data {
                                buffer.push((sample as f32 - u16::MAX as f32 / 2.0) / (u16::MAX as f32 / 2.0));
                            }
                        }
                    },
                    |err| eprintln!("Error in stream: {}", err),
                    None,
                )
            }
            _ => return Err(anyhow::anyhow!("Unsupported sample format")),
        };

        let stream = stream_result.map_err(|e| anyhow::anyhow!("Failed to build stream: {}", e))?;

        stream.play()?;

        // Keep the stream alive
        self._stream = Some(stream);

        // Spawn a thread to monitor the stop signal
        let stop_signal_clone = stop_signal.clone();
        let is_active_clone = is_active.clone();

        let handle = thread::spawn(move || {
            while !stop_signal_clone.load(Ordering::SeqCst) {
                thread::sleep(std::time::Duration::from_millis(100));
            }
            is_active_clone.store(false, Ordering::SeqCst);
        });

        self.recording_thread = Some(handle);
        Ok(())
    }

    pub fn stop(&mut self) -> Result<Vec<u8>> {
        self.stop_signal.store(true, Ordering::SeqCst);
        self.is_active.store(false, Ordering::SeqCst);

        // Drop the stream to stop recording
        self._stream = None;

        if let Some(handle) = self.recording_thread.take() {
            let _ = handle.join();
        }

        let buffer = self.audio_buffer.lock().unwrap();

        // Convert f32 samples to i16 PCM
        let pcm_data: Vec<i16> = buffer
            .iter()
            .map(|&s| (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)
            .collect();

        // Create WAV bytes manually
        let wav_bytes = self.create_wav(&pcm_data);

        Ok(wav_bytes)
    }

    fn create_wav(&self, pcm_data: &[i16]) -> Vec<u8> {
        let mut wav = Vec::new();

        // RIFF header
        wav.extend_from_slice(b"RIFF");

        // File size - 8 (will update later)
        let file_size = (36 + pcm_data.len() * 2) as u32;
        wav.extend_from_slice(&file_size.to_le_bytes());

        // WAVE format
        wav.extend_from_slice(b"WAVE");

        // fmt chunk
        wav.extend_from_slice(b"fmt ");

        // fmt chunk size (16 for PCM)
        wav.extend_from_slice(&16u32.to_le_bytes());

        // Audio format (1 = PCM)
        wav.extend_from_slice(&1u16.to_le_bytes());

        // Number of channels
        wav.extend_from_slice(&self.channels.to_le_bytes());

        // Sample rate
        wav.extend_from_slice(&self.sample_rate.to_le_bytes());

        // Byte rate (sample rate * channels * bits per sample / 8)
        let byte_rate = self.sample_rate * self.channels as u32 * 2;
        wav.extend_from_slice(&byte_rate.to_le_bytes());

        // Block align (channels * bits per sample / 8)
        let block_align = self.channels * 2;
        wav.extend_from_slice(&block_align.to_le_bytes());

        // Bits per sample
        wav.extend_from_slice(&16u16.to_le_bytes());

        // data chunk
        wav.extend_from_slice(b"data");

        // Data size
        let data_size = pcm_data.len() * 2;
        wav.extend_from_slice(&(data_size as u32).to_le_bytes());

        // PCM data
        for sample in pcm_data {
            wav.extend_from_slice(&sample.to_le_bytes());
        }

        wav
    }

    pub fn pause(&mut self) -> Result<()> {
        self.pause_signal.store(true, Ordering::SeqCst);
        if let Some(stream) = &self._stream {
            stream.pause()?;
        }
        Ok(())
    }

    pub fn resume(&mut self) -> Result<()> {
        self.pause_signal.store(false, Ordering::SeqCst);
        if let Some(stream) = &self._stream {
            stream.play()?;
        }
        Ok(())
    }

    pub fn get_audio_level(&self) -> f32 {
        let buffer = self.audio_buffer.lock().unwrap();
        if buffer.is_empty() {
            return 0.0;
        }

        // Calculate RMS (Root Mean Square) volume
        let sum: f32 = buffer.iter().map(|&s| s * s).sum();
        (sum / buffer.len() as f32).sqrt()
    }

    pub fn is_active(&self) -> bool {
        self.is_active.load(Ordering::SeqCst)
    }

    pub fn is_paused(&self) -> bool {
        self.pause_signal.load(Ordering::SeqCst)
    }

    pub fn get_sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn get_channels(&self) -> u16 {
        self.channels
    }
}

impl Default for AudioRecorder {
    fn default() -> Self {
        Self::new()
    }
}

// SAFETY: The audio recorder is only accessed from the main thread through Tauri commands
// which all run on the main thread. The stream is kept alive but we ensure it's
// only accessed when safe.
unsafe impl Send for AudioRecorder {}

// Make AudioRecorder safe to clone across threads
impl Clone for AudioRecorder {
    fn clone(&self) -> Self {
        Self {
            audio_buffer: self.audio_buffer.clone(),
            stop_signal: self.stop_signal.clone(),
            pause_signal: self.pause_signal.clone(),
            recording_thread: None,
            _stream: None,
            sample_rate: self.sample_rate,
            channels: self.channels,
            is_active: self.is_active.clone(),
        }
    }
}
