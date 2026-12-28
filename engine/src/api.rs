//! HTTP API for LocalGravity Engine

use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};
use tracing::{error, info};

use crate::engine::{Engine, EngineStatus};

/// API state
pub struct AppState {
    pub engine: Engine,
}

/// Chat completion request
#[derive(Debug, Deserialize)]
pub struct ChatRequest {
    pub messages: Vec<Message>,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: usize,
    #[serde(default = "default_temperature")]
    pub temperature: f64,
    #[serde(default = "default_top_p")]
    pub top_p: f64,
    #[serde(default)]
    pub stream: bool,
}

fn default_max_tokens() -> usize { 512 }
fn default_temperature() -> f64 { 0.7 }
fn default_top_p() -> f64 { 0.9 }

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Message {
    pub role: String,
    pub content: String,
}

/// Load model request
#[derive(Debug, Deserialize)]
pub struct LoadModelRequest {
    pub path: String,
}

/// API response
#[derive(Debug, Serialize)]
pub struct ApiResponse<T: Serialize> {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Start the API server
pub async fn serve(addr: SocketAddr, engine: Engine) -> anyhow::Result<()> {
    let state = Arc::new(AppState { engine });

    let app = Router::new()
        // Health & Status
        .route("/health", get(health))
        .route("/v1/status", get(get_status))
        
        // Model management
        .route("/v1/models/load", post(load_model))
        .route("/v1/models/unload", post(unload_model))
        
        // Chat completions (OpenAI-compatible)
        .route("/v1/chat/completions", post(chat_completions))
        
        // Legacy endpoint
        .route("/v1/generate", post(generate))
        
        .layer(CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    info!("🌐 API server listening on {}", addr);
    
    axum::serve(listener, app).await?;

    Ok(())
}

/// Health check
async fn health() -> Json<ApiResponse<serde_json::Value>> {
    Json(ApiResponse {
        success: true,
        data: Some(serde_json::json!({ "status": "ok" })),
        error: None,
    })
}

/// Get engine status
async fn get_status(State(state): State<Arc<AppState>>) -> Json<ApiResponse<EngineStatus>> {
    let status = state.engine.status().await;
    Json(ApiResponse {
        success: true,
        data: Some(status),
        error: None,
    })
}

/// Load a model
async fn load_model(
    State(state): State<Arc<AppState>>,
    Json(req): Json<LoadModelRequest>,
) -> Json<ApiResponse<()>> {
    match state.engine.load_model(&req.path).await {
        Ok(()) => Json(ApiResponse {
            success: true,
            data: None,
            error: None,
        }),
        Err(e) => {
            error!("Failed to load model: {}", e);
            Json(ApiResponse {
                success: false,
                data: None,
                error: Some(e.to_string()),
            })
        }
    }
}

/// Unload current model
async fn unload_model(State(state): State<Arc<AppState>>) -> Json<ApiResponse<()>> {
    match state.engine.unload_model().await {
        Ok(()) => Json(ApiResponse {
            success: true,
            data: None,
            error: None,
        }),
        Err(e) => Json(ApiResponse {
            success: false,
            data: None,
            error: Some(e.to_string()),
        }),
    }
}

/// Chat completions (OpenAI-compatible)
async fn chat_completions(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ChatRequest>,
) -> axum::response::Response {
    // Build prompt from messages
    let prompt = build_prompt(&req.messages);

    // Note: Streaming temporarily disabled - will be added in v0.2
    if req.stream {
        // For now, just do non-streaming
        info!("Stream requested, using non-streaming mode (streaming coming in v0.2)");
    }

    // Non-streaming response
    match state.engine.generate(&prompt, req.max_tokens, req.temperature, req.top_p).await {
        Ok(text) => {
            Json(ApiResponse {
                success: true,
                data: Some(serde_json::json!({
                    "choices": [{
                        "message": {
                            "role": "assistant",
                            "content": text
                        }
                    }]
                })),
                error: None,
            }).into_response()
        }
        Err(e) => {
            error!("Generation error: {}", e);
            (StatusCode::INTERNAL_SERVER_ERROR, Json(ApiResponse::<()> {
                success: false,
                data: None,
                error: Some(e.to_string()),
            })).into_response()
        }
    }
}

/// Legacy generate endpoint
async fn generate(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ChatRequest>,
) -> Json<ApiResponse<serde_json::Value>> {
    let prompt = build_prompt(&req.messages);
    
    match state.engine.generate(&prompt, req.max_tokens, req.temperature, req.top_p).await {
        Ok(text) => Json(ApiResponse {
            success: true,
            data: Some(serde_json::json!({ "text": text })),
            error: None,
        }),
        Err(e) => Json(ApiResponse {
            success: false,
            data: None,
            error: Some(e.to_string()),
        }),
    }
}

/// Build prompt from chat messages (Qwen-style)
fn build_prompt(messages: &[Message]) -> String {
    let mut prompt = String::new();
    
    for msg in messages {
        match msg.role.as_str() {
            "system" => {
                prompt.push_str(&format!("<|im_start|>system\n{}<|im_end|>\n", msg.content));
            }
            "user" => {
                prompt.push_str(&format!("<|im_start|>user\n{}<|im_end|>\n", msg.content));
            }
            "assistant" => {
                prompt.push_str(&format!("<|im_start|>assistant\n{}<|im_end|>\n", msg.content));
            }
            _ => {
                prompt.push_str(&format!("<|im_start|>{}\n{}<|im_end|>\n", msg.role, msg.content));
            }
        }
    }
    
    prompt.push_str("<|im_start|>assistant\n");
    prompt
}
