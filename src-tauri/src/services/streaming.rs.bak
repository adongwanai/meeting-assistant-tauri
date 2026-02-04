use anyhow::Result;
use tokio::sync::mpsc;
use std::time::Duration;

pub struct StreamingTranscriber {
    segment_duration: Duration,
    asr_endpoint: String,
}

impl StreamingTranscriber {
    pub fn new(asr_endpoint: String, segment_duration_secs: u64) -> Self {
        Self {
            segment_duration: Duration::from_secs(segment_duration_secs),
            asr_endpoint,
        }
    }

    pub async fn start_streaming_transcription<F>(
        &self,
        mut audio_receiver: mpsc::Receiver<Vec<u8>>,
        mut callback: F,
    ) -> Result<()>
    where
        F: FnMut(String),
    {
        let mut segment_index = 0;
        
        while let Some(audio_chunk) = audio_receiver.recv().await {
            segment_index += 1;
            
            // Transcribe this segment
            match self.transcribe_segment(audio_chunk).await {
                Ok(transcript) => {
                    callback(transcript);
                }
                Err(e) => {
                    eprintln!("Failed to transcribe segment {}: {}", segment_index, e);
                }
            }
        }
        
        Ok(())
    }

    async fn transcribe_segment(&self, audio_data: Vec<u8>) -> Result<String> {
        let client = reqwest::Client::new();
        let form = reqwest::multipart::Form::new()
            .part("audio", reqwest::multipart::Part::bytes(audio_data));
        
        let response = client
            .post(&self.asr_endpoint)
            .multipart(form)
            .send()
            .await?
            .error_for_status()?;
        
        let result: serde_json::Value = response.json().await?;
        let transcript = result["text"]
            .as_str()
            .unwrap_or("")
            .to_string();
        
        Ok(transcript)
    }
}
