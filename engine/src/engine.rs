//! Core inference engine

use anyhow::{Context, Result};
use candle_core::Device;
use candle_transformers::generation::LogitsProcessor;
use std::sync::Arc;
use tokio::sync::RwLock;
use tracing::{debug, info, warn};

pub use crate::model::{Model, Tokenizer};

/// Engine configuration
#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub model_path: Option<String>,
    pub context_length: usize,
    pub gpu_layers: usize,
    pub threads: usize,
}

/// Engine state
pub struct EngineState {
    pub model: Option<Model>,
    pub tokenizer: Option<Tokenizer>,
    pub device: Device,
    pub config: EngineConfig,
}

/// The main inference engine
pub struct Engine {
    state: Arc<RwLock<EngineState>>,
}

impl Engine {
    /// Create a new engine instance
    pub fn new(config: EngineConfig) -> Result<Self> {
        // Determine device (Metal on macOS, CPU fallback)
        let device = if config.gpu_layers > 0 {
            Self::create_gpu_device()?
        } else {
            info!("Using CPU device");
            Device::Cpu
        };

        let state = EngineState {
            model: None,
            tokenizer: None,
            device,
            config,
        };

        Ok(Self {
            state: Arc::new(RwLock::new(state)),
        })
    }

    /// Try to create a GPU device
    #[cfg(feature = "metal")]
    fn create_gpu_device() -> Result<Device> {
        info!("Attempting to create Metal device for Apple Silicon");
        match Device::new_metal(0) {
            Ok(device) => {
                info!("✅ Metal device created successfully");
                Ok(device)
            }
            Err(e) => {
                warn!("Metal not available, falling back to CPU: {}", e);
                Ok(Device::Cpu)
            }
        }
    }

    #[cfg(not(feature = "metal"))]
    fn create_gpu_device() -> Result<Device> {
        warn!("GPU support not compiled, using CPU");
        Ok(Device::Cpu)
    }

    /// Load a model (HuggingFace ID or local path)
    pub async fn load_model(&self, path: &str) -> Result<()> {
        let mut state = self.state.write().await;
        
        info!("Loading model: {}", path);

        // Check if it's a GGUF file
        let is_gguf = path.to_lowercase().ends_with(".gguf");
        
        // Load model
        let model = if is_gguf {
            Model::from_gguf(path, &state.device, state.config.context_length)?
        } else {
            // Assume HuggingFace model ID or safetensors path
            Model::from_hf(path, &state.device, state.config.context_length)?
        };

        // Load tokenizer
        let tokenizer = Tokenizer::from_pretrained(path)
            .context("Failed to load tokenizer")?;

        state.model = Some(model);
        state.tokenizer = Some(tokenizer);

        info!("✅ Model and tokenizer loaded successfully");
        Ok(())
    }

    /// Unload current model
    pub async fn unload_model(&self) -> Result<()> {
        let mut state = self.state.write().await;
        state.model = None;
        state.tokenizer = None;
        info!("Model unloaded");
        Ok(())
    }

    /// Generate tokens (non-streaming)
    pub async fn generate(
        &self,
        prompt: &str,
        max_tokens: usize,
        temperature: f64,
        top_p: f64,
    ) -> Result<String> {
        let state = self.state.read().await;
        
        let model = state.model.as_ref()
            .context("No model loaded")?;
        let tokenizer = state.tokenizer.as_ref()
            .context("No tokenizer loaded")?;

        // Encode prompt
        let mut tokens = tokenizer.encode(prompt)?;
        info!("Prompt tokens: {}", tokens.len());

        // Create logits processor
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_secs();
        let mut logits_processor = LogitsProcessor::new(seed, Some(temperature), Some(top_p));
        
        // Clone for generation
        let model = model.clone();
        let tokenizer = tokenizer.clone();
        let device = state.device.clone();
        let context_length = state.config.context_length;
        let eos_token = tokenizer.eos_token();

        // Reset cache
        model.reset_cache();

        let mut result = String::new();
        let mut generated_tokens = 0;
        let mut index_pos = 0;

        while generated_tokens < max_tokens {
            // Create input tensor
            let input = candle_core::Tensor::new(&tokens[..], &device)?;
            
            // Forward pass
            let logits = model.forward(&input, index_pos)?;
            
            // Get logits for last token
            let last_idx = tokens.len() - 1;
            let logits = logits.get(last_idx)?;
            
            // Sample next token
            let next_token = logits_processor.sample(&logits)?;
            
            // Update position
            index_pos += tokens.len();
            
            // Check for EOS
            if next_token == eos_token {
                debug!("EOS token reached");
                break;
            }

            // Decode token
            let token_str = tokenizer.decode(&[next_token])?;
            result.push_str(&token_str);

            // Update for next iteration
            tokens = vec![next_token];
            generated_tokens += 1;

            if index_pos > context_length {
                debug!("Context length reached");
                break;
            }
        }

        Ok(result)
    }

    /// Get engine status
    pub async fn status(&self) -> EngineStatus {
        let state = self.state.read().await;
        
        let device_str = match &state.device {
            Device::Cpu => "cpu".to_string(),
            #[cfg(feature = "metal")]
            Device::Metal(_) => "metal".to_string(),
            #[cfg(feature = "cuda")]
            Device::Cuda(_) => "cuda".to_string(),
            _ => "unknown".to_string(),
        };

        EngineStatus {
            model_loaded: state.model.is_some(),
            device: device_str,
            context_length: state.config.context_length,
            gpu_layers: state.config.gpu_layers,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct EngineStatus {
    pub model_loaded: bool,
    pub device: String,
    pub context_length: usize,
    pub gpu_layers: usize,
}
