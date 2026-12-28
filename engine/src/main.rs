//! LocalGravity Engine - High-performance local LLM inference
//!
//! Architecture:
//! - Candle for ML inference (supports Metal on macOS, Vulkan on Linux/Windows)
//! - GGUF model loading with quantization support
//! - HTTP API for communication with Electron app
//! - Streaming token generation via SSE

mod api;
mod engine;
mod model;

use anyhow::Result;
use clap::Parser;
use std::net::SocketAddr;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[derive(Parser, Debug)]
#[command(author, version, about, long_about = None)]
struct Args {
    /// Port to listen on
    #[arg(short, long, default_value = "7860")]
    port: u16,

    /// Host to bind to
    #[arg(long, default_value = "127.0.0.1")]
    host: String,

    /// Model path (GGUF file)
    #[arg(short, long)]
    model: Option<String>,

    /// Context length
    #[arg(long, default_value = "4096")]
    context_length: usize,

    /// GPU layers to offload (0 = CPU only)
    #[arg(short, long, default_value = "0")]
    gpu_layers: usize,

    /// Threads for CPU inference
    #[arg(long, default_value = "4")]
    threads: usize,
}

#[tokio::main]
async fn main() -> Result<()> {
    // Initialize logging
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "localgravity_engine=info,axum=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let args = Args::parse();

    // Initialize engine
    let engine = engine::Engine::new(engine::EngineConfig {
        model_path: args.model.clone(),
        context_length: args.context_length,
        gpu_layers: args.gpu_layers,
        threads: args.threads,
    })?;

    // Start API server
    let addr: SocketAddr = format!("{}:{}", args.host, args.port).parse()?;
    tracing::info!("🚀 LocalGravity Engine starting on {}", addr);
    
    if let Some(model) = &args.model {
        tracing::info!("📦 Model: {}", model);
    }
    tracing::info!("🔧 GPU Layers: {}, Threads: {}", args.gpu_layers, args.threads);
    tracing::info!("📏 Context Length: {}", args.context_length);

    api::serve(addr, engine).await?;

    Ok(())
}
