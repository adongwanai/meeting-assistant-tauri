use async_trait::async_trait;
use anyhow::Result;
use crate::models::{TranscriptResult, TranscribeOptions};

/// ASR Service Abstraction Layer
/// Supports multiple ASR backends: Whisper.cpp, Faster-Whisper, Whisper-X, Custom
#[async_trait]
pub trait ASRService: Send + Sync {
    fn name(&self) -> &str;
    fn service_type(&self) -> &str;

    async fn transcribe(
        &self,
        audio: Vec<u8>,
        options: Option<TranscribeOptions>,
    ) -> Result<TranscriptResult>;

    async fn check_health(&self) -> Result<bool>;
}

/// Whisper.cpp Service Implementation
pub struct WhisperCppService {
    endpoint: String,
}

impl WhisperCppService {
    pub fn new(endpoint: String) -> Self {
        Self { endpoint }
    }
}

#[async_trait]
impl ASRService for WhisperCppService {
    fn name(&self) -> &str {
        "Whisper.cpp"
    }

    fn service_type(&self) -> &str {
        "whisper-cpp"
    }

    async fn transcribe(
        &self,
        audio: Vec<u8>,
        _options: Option<TranscribeOptions>,
    ) -> Result<TranscriptResult> {
        let client = reqwest::Client::new();
        let form = reqwest::multipart::Form::new()
            .part("audio", reqwest::multipart::Part::bytes(audio))
            .text("output", "json");

        let response = client
            .post(format!("{}/inference", self.endpoint))
            .multipart(form)
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        
        Ok(TranscriptResult {
            text: result["text"].as_str().unwrap_or("").to_string(),
            segments: vec![],
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let response = client
            .get(format!("{}/health", self.endpoint))
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}

/// Faster-Whisper Service Implementation
pub struct FasterWhisperService {
    endpoint: String,
}

impl FasterWhisperService {
    pub fn new(endpoint: String) -> Self {
        Self { endpoint }
    }
}

#[async_trait]
impl ASRService for FasterWhisperService {
    fn name(&self) -> &str {
        "Faster-Whisper"
    }

    fn service_type(&self) -> &str {
        "faster-whisper"
    }

    async fn transcribe(
        &self,
        audio: Vec<u8>,
        _options: Option<TranscribeOptions>,
    ) -> Result<TranscriptResult> {
        let client = reqwest::Client::new();
        let form = reqwest::multipart::Form::new()
            .part("audio", reqwest::multipart::Part::bytes(audio));

        let response = client
            .post(format!("{}/v1/transcribe", self.endpoint))
            .multipart(form)
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        
        Ok(TranscriptResult {
            text: result["text"].as_str().unwrap_or("").to_string(),
            segments: vec![],
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let response = client
            .get(format!("{}/health", self.endpoint))
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}

/// Custom ASR Service Implementation (HTTP API)
pub struct CustomASRService {
    endpoint: String,
}

impl CustomASRService {
    pub fn new(endpoint: String) -> Self {
        Self { endpoint }
    }
}

#[async_trait]
impl ASRService for CustomASRService {
    fn name(&self) -> &str {
        "Custom ASR"
    }

    fn service_type(&self) -> &str {
        "custom"
    }

    async fn transcribe(
        &self,
        audio: Vec<u8>,
        _options: Option<TranscribeOptions>,
    ) -> Result<TranscriptResult> {
        let client = reqwest::Client::new();
        let form = reqwest::multipart::Form::new()
            .part("file", reqwest::multipart::Part::bytes(audio));

        let response = client
            .post(&self.endpoint)
            .multipart(form)
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        
        Ok(TranscriptResult {
            text: result["text"].as_str().unwrap_or("").to_string(),
            segments: vec![],
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let response = client
            .get(&self.endpoint)
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}
