use anyhow::Result;
use crate::models::{ChatMessage, ChatResponse};

/// LLM Service Abstraction Layer
/// Supports multiple LLM backends: Ollama, LM Studio, LocalAI, OpenAI
pub trait LLMService: Send + Sync {
    fn name(&self) -> &str;
    fn service_type(&self) -> &str;

    async fn chat(&self, messages: Vec<ChatMessage>) -> Result<ChatResponse>;
    async fn check_health(&self) -> Result<bool>;

    async fn summarize(&self, text: &str) -> Result<String> {
        let prompt = format!(
            "请为以下会议记录生成一个简洁的摘要（不超过500字）：\n\n{}",
            text
        );
        let messages = vec![ChatMessage {
            role: "user".to_string(),
            content: prompt,
        }];
        let response = self.chat(messages).await?;
        Ok(response.content)
    }

    async fn extract_action_items(&self, text: &str) -> Result<Vec<String>> {
        let prompt = format!(
            "请从以下会议记录中提取所有待办事项，每行一个：\n\n{}",
            text
        );
        let messages = vec![ChatMessage {
            role: "user".to_string(),
            content: prompt,
        }];
        let response = self.chat(messages).await?;
        let items: Vec<String> = response
            .content
            .split('\n')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Ok(items)
    }

    async fn extract_key_points(&self, text: &str) -> Result<Vec<String>> {
        let prompt = format!(
            "请从以下会议记录中提取关键要点，每个要点一行：\n\n{}",
            text
        );
        let messages = vec![ChatMessage {
            role: "user".to_string(),
            content: prompt,
        }];
        let response = self.chat(messages).await?;
        let points: Vec<String> = response
            .content
            .split('\n')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Ok(points)
    }
}

/// Ollama Service Implementation
pub struct OllamaService {
    endpoint: String,
    model: String,
}

impl OllamaService {
    pub fn new(endpoint: String, model: Option<String>) -> Self {
        Self {
            endpoint,
            model: model.unwrap_or("llama2".to_string()),
        }
    }
}

impl LLMService for OllamaService {
    fn name(&self) -> &str {
        "Ollama"
    }

    fn service_type(&self) -> &str {
        "ollama"
    }

    async fn chat(&self, messages: Vec<ChatMessage>) -> Result<ChatResponse> {
        let client = reqwest::Client::new();
        let body = serde_json::json!({
            "model": self.model,
            "messages": messages,
            "stream": false
        });

        let response = client
            .post(format!("{}/api/chat", self.endpoint))
            .json(&body)
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        let content = result["message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_string();

        Ok(ChatResponse {
            content,
            finish_reason: result["done"].as_bool().map(|d| if d { "stop".to_string() } else { "".to_string() }),
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let response = client
            .get(format!("{}/api/tags", self.endpoint))
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}

/// LM Studio Service Implementation
pub struct LMStudioService {
    endpoint: String,
}

impl LMStudioService {
    pub fn new(endpoint: String) -> Self {
        Self { endpoint }
    }
}

impl LLMService for LMStudioService {
    fn name(&self) -> &str {
        "LM Studio"
    }

    fn service_type(&self) -> &str {
        "lm-studio"
    }

    async fn chat(&self, messages: Vec<ChatMessage>) -> Result<ChatResponse> {
        let client = reqwest::Client::new();
        let body = serde_json::json!({
            "messages": messages,
            "temperature": 0.7,
            "max_tokens": 2000
        });

        let response = client
            .post(format!("{}/v1/chat/completions", self.endpoint))
            .json(&body)
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        let content = result["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_string();

        Ok(ChatResponse {
            content,
            finish_reason: result["choices"][0]["finish_reason"]
                .as_str()
                .map(|s| s.to_string()),
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let response = client
            .get(format!("{}/v1/models", self.endpoint))
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}

/// OpenAI Compatible Service Implementation
pub struct OpenAIService {
    endpoint: String,
    api_key: Option<String>,
}

impl OpenAIService {
    pub fn new(endpoint: String, api_key: Option<String>) -> Self {
        Self { endpoint, api_key }
    }
}

impl LLMService for OpenAIService {
    fn name(&self) -> &str {
        "OpenAI"
    }

    fn service_type(&self) -> &str {
        "openai"
    }

    async fn chat(&self, messages: Vec<ChatMessage>) -> Result<ChatResponse> {
        let client = reqwest::Client::new();
        let body = serde_json::json!({
            "model": "gpt-3.5-turbo",
            "messages": messages
        });

        let mut request = client
            .post(format!("{}/chat/completions", self.endpoint))
            .json(&body);

        if let Some(api_key) = &self.api_key {
            request = request.header("Authorization", format!("Bearer {}", api_key));
        }

        let response = request
            .send()
            .await?
            .error_for_status()?;

        let result: serde_json::Value = response.json().await?;
        let content = result["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_string();

        Ok(ChatResponse {
            content,
            finish_reason: result["choices"][0]["finish_reason"]
                .as_str()
                .map(|s| s.to_string()),
        })
    }

    async fn check_health(&self) -> Result<bool> {
        let client = reqwest::Client::new();
        let mut request = client.get(format!("{}/models", self.endpoint));

        if let Some(api_key) = &self.api_key {
            request = request.header("Authorization", format!("Bearer {}", api_key));
        }

        let response = request.send().await?;
        Ok(response.status().is_success())
    }
}
