use crate::models::{ServiceInfo, ServiceStatus, ServiceType};

pub struct ServiceDiscovery;

impl ServiceDiscovery {
    pub fn new() -> Self {
        Self
    }

    pub async fn discover_all(&self) -> Result<Vec<ServiceInfo>, String> {
        let mut services = Vec::new();

        // Common ASR/LLM service ports
        let common_ports = vec![
            (11434, "Ollama", ServiceType::LLM),
            (1234, "LM Studio", ServiceType::LLM),
            (8080, "LocalAI", ServiceType::LLM),
            (8000, "vLLM/FastChat", ServiceType::LLM),
            (7860, "Text Generation WebUI", ServiceType::LLM),
            (5000, "Whisper.cpp", ServiceType::ASR),
            (5001, "Faster-Whisper", ServiceType::ASR),
        ];

        for (port, name, service_type) in common_ports {
            if let Ok(status) = self.check_port(port).await {
                services.push(ServiceInfo {
                    name: name.to_string(),
                    url: format!("http://localhost:{}", port),
                    service_type,
                    status,
                });
            }
        }

        Ok(services)
    }

    async fn check_port(&self, port: u16) -> Result<ServiceStatus, String> {
        let url = format!("http://localhost:{}", port);
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(2))
            .build();

        match client {
            Ok(client) => {
                match client.get(&url).send().await {
                    Ok(response) => {
                        if response.status().is_success() {
                            Ok(ServiceStatus::Online)
                        } else {
                            Ok(ServiceStatus::Unstable)
                        }
                    }
                    Err(_) => Ok(ServiceStatus::Offline),
                }
            }
            Err(_) => Ok(ServiceStatus::Offline),
        }
    }
}
