param([string]$Video)
$ErrorActionPreference = 'Stop'
$env:HF_HOME = 'D:/AdaptivePath-AI/models/huggingface'
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'
$env:OLLAMA_MODELS = 'D:/AdaptivePath-AI/models/ollama'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_MODEL = 'qwen3:4b-instruct'
$env:VISION_MODEL = 'qwen3-vl:2b-instruct'
$env:VISION_TIMEOUT_SECONDS = '600'
$env:GENERATION_TIMEOUT_SECONDS = '600'
$env:WHISPER_MODEL = 'small'
$env:WHISPER_FALLBACK_MODEL = 'base'
$env:AI_DEV_MODE = 'false'
$tokenLine = Get-Content (Join-Path $PSScriptRoot '../server/.env') | Where-Object { $_ -match '^AI_SERVICE_TOKEN=' } | Select-Object -Last 1
if (-not $tokenLine) { throw 'Configure AI_SERVICE_TOKEN in server/.env first.' }
$env:AI_SERVICE_TOKEN = $tokenLine.Substring('AI_SERVICE_TOKEN='.Length)
$env:ALLOW_CLOUD_FALLBACK = 'false'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Video) {
    & 'D:/AdaptivePath-AI/venv/Scripts/python.exe' -m ai_service.test_lecture $Video
    if ($LASTEXITCODE -ne 0) { throw 'Lecture pipeline test failed. See output above.' }
} else {
    & 'D:/AdaptivePath-AI/venv/Scripts/python.exe' -m ai_service.app
}
