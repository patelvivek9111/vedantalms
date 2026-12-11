# DocViewer production env — repo is already wired; this script verifies + prints apply steps.

Write-Host "=== DocViewer production env ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Already baked in repo:"
Write-Host "  Dockerfile              DOCVIEWER_* + LibreOffice packages + VITE bake-in"
Write-Host "  docker-compose.prod.yml REDIS_URL + DOCVIEWER_* on api"
Write-Host "  render.yaml             REDIS_URL from redis + DOCVIEWER_* on web"
Write-Host "  vercel.json             VITE_DOCVIEWER_ANNOTATIONS=true"
Write-Host "  frontend/.env.production VITE_DOCVIEWER_ANNOTATIONS=true"
Write-Host ""
Write-Host "Apply on hosts:"
Write-Host "  Docker:  docker compose -f docker-compose.prod.yml up -d --build"
Write-Host "  Render:  sync Blueprint (render.yaml) then redeploy web"
Write-Host "  Vercel:  redeploy (picks vercel.json / .env.production)"
Write-Host ""
Write-Host "Manual paste (if Blueprint/CLI unavailable):"
Write-Host "  API:  DOCVIEWER_ANNOTATIONS_ENABLED=true"
Write-Host "        DOCVIEWER_LIBREOFFICE_PATH=/usr/bin/soffice"
Write-Host "        DOCVIEWER_CONVERT_CONCURRENCY=2"
Write-Host "        REDIS_URL=<redis url>"
Write-Host "  FE:   VITE_DOCVIEWER_ANNOTATIONS=true"
Write-Host ""

$lo = "C:\Program Files\LibreOffice\program\soffice.exe"
if (Test-Path $lo) {
  Write-Host "Local LibreOffice: OK ($lo)" -ForegroundColor Green
} else {
  Write-Host "Local LibreOffice: missing — winget install TheDocumentFoundation.LibreOffice" -ForegroundColor Yellow
}
