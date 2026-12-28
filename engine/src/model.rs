//! Model loading and inference
//! 
//! Supports:
//! - HuggingFace models (downloaded on demand)
//! - Metal acceleration on macOS

use anyhow::{Context, Result};
use candle_core::{Device, Tensor, DType};
use candle_nn::VarBuilder;
use candle_transformers::models::llama::{Llama, Cache, Config as LlamaConfig};
use hf_hub::{api::sync::Api};
use std::sync::{Arc, Mutex};
use std::path::PathBuf;
use tracing::{info, warn};

/// Tokenizer wrapper
#[derive(Clone)]
pub struct Tokenizer {
    inner: tokenizers::Tokenizer,
    eos_token_id: u32,
    bos_token_id: u32,
}

impl Tokenizer {
    /// Load tokenizer from HuggingFace model ID or local path
    pub fn from_pretrained(model_id: &str) -> Result<Self> {
        let tokenizer = if PathBuf::from(model_id).exists() {
            tokenizers::Tokenizer::from_file(model_id)
                .map_err(|e| anyhow::anyhow!("Failed to load tokenizer from file: {}", e))?
        } else {
            // Download from HuggingFace Hub
            let api = Api::new()?;
            let repo = api.model(model_id.to_string());
            let tokenizer_path = repo.get("tokenizer.json")?;
            tokenizers::Tokenizer::from_file(tokenizer_path)
                .map_err(|e| anyhow::anyhow!("Failed to load tokenizer: {}", e))?
        };

        // Get special tokens
        let vocab = tokenizer.get_vocab(true);
        let eos_token_id = vocab.get("").copied()
            .or_else(|| vocab.get("</s>").copied())
            .or_else(|| vocab.get("<|end|>").copied())
            .unwrap_or_else(|| {
                warn!("Could not find EOS token, using 0");
                0
            });
        
        let bos_token_id = vocab.get("<|startoftext|>").copied()
            .or_else(|| vocab.get("<s>").copied())
            .or_else(|| vocab.get("<|begin|>").copied())
            .unwrap_or_else(|| {
                warn!("Could not find BOS token, using 1");
                1
            });

        Ok(Self {
            inner: tokenizer,
            eos_token_id,
            bos_token_id,
        })
    }

    /// Encode text to tokens
    pub fn encode(&self, text: &str) -> Result<Vec<u32>> {
        let encoding = self.inner.encode(text, true)
            .map_err(|e| anyhow::anyhow!("Tokenization error: {}", e))?;
        Ok(encoding.get_ids().to_vec())
    }

    /// Decode tokens to text
    pub fn decode(&self, tokens: &[u32]) -> Result<String> {
        let text = self.inner.decode(tokens, false)
            .map_err(|e| anyhow::anyhow!("Decoding error: {}", e))?;
        Ok(text)
    }

    /// Get EOS token ID
    pub fn eos_token(&self) -> u32 {
        self.eos_token_id
    }

    /// Get BOS token ID
    #[allow(dead_code)]
    pub fn bos_token(&self) -> u32 {
        self.bos_token_id
    }
}

/// Model configuration
#[derive(Debug, Clone)]
pub struct ModelConfig {
    pub context_length: usize,
    pub hidden_size: usize,
    pub num_layers: usize,
    pub num_heads: usize,
    pub vocab_size: usize,
}

/// Model wrapper supporting multiple architectures
pub struct Model {
    inner: Llama,
    config: ModelConfig,
    device: Device,
    cache: Arc<Mutex<Cache>>,
    llama_config: LlamaConfig,
}

// Manual Clone implementation since Cache doesn't implement Clone
impl Clone for Model {
    fn clone(&self) -> Self {
        let new_cache = Cache::new(
            true, // use_kv_cache
            DType::F32,
            &self.llama_config,
            &self.device,
        ).unwrap_or_else(|_| Cache::new(false, DType::F32, &self.llama_config, &self.device).unwrap());
        
        Self {
            inner: self.inner.clone(),
            config: self.config.clone(),
            device: self.device.clone(),
            cache: Arc::new(Mutex::new(new_cache)),
            llama_config: self.llama_config.clone(),
        }
    }
}

impl Model {
    /// Load a model from HuggingFace
    pub fn from_hf(model_id: &str, device: &Device, context_length: usize) -> Result<Self> {
        info!("Downloading model from HuggingFace: {}", model_id);
        
        let api = Api::new()?;
        let repo = api.model(model_id.to_string());
        
        // Download model files
        let config_path = repo.get("config.json")?;
        
        // Try to get safetensors or pytorch weights
        let weights_path = repo.get("model.safetensors")
            .or_else(|_| repo.get("pytorch_model.bin"))?;
        
        info!("Model files downloaded");

        // Load config
        let config_content = std::fs::read_to_string(&config_path)?;
        let hf_config: serde_json::Value = serde_json::from_str(&config_content)?;
        
        let hidden_size = hf_config["hidden_size"].as_u64().unwrap_or(4096) as usize;
        let num_layers = hf_config["num_hidden_layers"].as_u64().unwrap_or(32) as usize;
        let num_heads = hf_config["num_attention_heads"].as_u64().unwrap_or(32) as usize;
        let vocab_size = hf_config["vocab_size"].as_u64().unwrap_or(152000) as usize;
        let intermediate_size = hf_config["intermediate_size"].as_u64().unwrap_or(hidden_size as u64 * 4 / 3 * 2) as usize;
        
        info!("Model config: hidden={}, layers={}, heads={}, vocab={}, intermediate={}", 
              hidden_size, num_layers, num_heads, vocab_size, intermediate_size);

        // Create LLaMA config
        let llama_config = LlamaConfig {
            hidden_size,
            intermediate_size,
            num_attention_heads: num_heads,
            num_hidden_layers: num_layers,
            num_key_value_heads: num_heads,
            rms_norm_eps: 1e-5,
            rope_theta: 10000.0,
            bos_token_id: Some(1),
            eos_token_id: None,
            max_position_embeddings: context_length,
            tie_word_embeddings: false,
            rope_scaling: None,
            use_flash_attn: false,
            vocab_size,
        };

        // Load weights
        info!("Loading weights into memory...");
        let vb = unsafe { 
            VarBuilder::from_mmaped_safetensors(
                &[weights_path], 
                DType::F32, 
                device
            )?
        };

        // Create model
        info!("Building model...");
        let model = Llama::load(vb, &llama_config)
            .context("Failed to create Llama model")?;

        // Create cache for inference
        let cache = Arc::new(Mutex::new(
            Cache::new(true, DType::F32, &llama_config, device)
                .unwrap_or_else(|_| Cache::new(false, DType::F32, &llama_config, device).unwrap())
        ));

        info!("✅ Model loaded successfully");

        Ok(Self {
            inner: model,
            config: ModelConfig {
                context_length,
                hidden_size,
                num_layers,
                num_heads,
                vocab_size,
            },
            device: device.clone(),
            cache,
            llama_config,
        })
    }

    /// Load a GGUF model (placeholder)
    #[allow(dead_code)]
    pub fn from_gguf(_path: &str, _device: &Device, _context_length: usize) -> Result<Self> {
        anyhow::bail!(
            "GGUF loading not implemented. \
            Use HuggingFace model ID (e.g., 'Qwen/Qwen2.5-7B-Instruct')"
        )
    }

    /// Forward pass with cache
    pub fn forward(&self, input: &Tensor, index_pos: usize) -> Result<Tensor> {
        let mut cache = self.cache.lock().unwrap();
        let logits = self.inner.forward(input, index_pos, &mut cache)?;
        Ok(logits)
    }

    /// Get model config
    #[allow(dead_code)]
    pub fn config(&self) -> &ModelConfig {
        &self.config
    }

    /// Reset cache for new generation
    pub fn reset_cache(&self) {
        let new_cache = Cache::new(true, DType::F32, &self.llama_config, &self.device)
            .unwrap_or_else(|_| Cache::new(false, DType::F32, &self.llama_config, &self.device).unwrap());
        let mut cache = self.cache.lock().unwrap();
        *cache = new_cache;
    }
}
