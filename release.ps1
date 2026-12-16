# 새 버전 배포: 버전 올리기 → 커밋/태그 → GitHub에 푸시
# GitHub Actions가 설치 파일을 빌드해 Releases에 올리고, 설치된 위젯이 자동 업데이트됩니다.
#   사용법:  .\release.ps1          (1.0.0 → 1.0.1)
#            .\release.ps1 minor    (1.0.0 → 1.1.0)
param([ValidateSet('patch', 'minor', 'major')][string]$bump = 'patch')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (git status --porcelain) {
  git add -A
  git commit -m "Update widget"
}
npm version $bump -m "Release v%s"
git push origin HEAD "v$((Get-Content package.json -Raw | ConvertFrom-Json).version)"  # 새 태그만 올림 (정리된 옛 태그가 되살아나지 않게)
$v = (Get-Content package.json -Raw | ConvertFrom-Json).version
Write-Host ""
Write-Host "v$v 배포를 시작했습니다. 약 5분 후 GitHub Releases에 설치 파일이 올라갑니다." -ForegroundColor Green
