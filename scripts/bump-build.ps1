param(
    [switch]$DryRun
)

$gameFile = "game.js"
$htmlFile = "index.html"

if (!(Test-Path $gameFile)) {
    throw "Missing $gameFile"
}
if (!(Test-Path $htmlFile)) {
    throw "Missing $htmlFile"
}

$gameContent = Get-Content -Path $gameFile -Raw
$match = [regex]::Match($gameContent, 'const BUILD_NUMBER = (\d+);')
if (!$match.Success) {
    throw "Could not find BUILD_NUMBER in $gameFile"
}

$currentBuild = [int]$match.Groups[1].Value
$nextBuild = $currentBuild + 1

if ($DryRun) {
    Write-Host "Current build: $currentBuild"
    Write-Host "Next build: $nextBuild"
    exit 0
}

$updatedGame = [regex]::Replace(
    $gameContent,
    'const BUILD_NUMBER = \d+;',
    "const BUILD_NUMBER = $nextBuild;",
    1
)
Set-Content -Path $gameFile -Value $updatedGame -NoNewline

$htmlContent = Get-Content -Path $htmlFile -Raw
$updatedHtml = [regex]::Replace(
    $htmlContent,
    '<div id="build-number">Build \d+</div>',
    ('<div id="build-number">Build ' + $nextBuild + '</div>'),
    1
)
Set-Content -Path $htmlFile -Value $updatedHtml -NoNewline

Write-Host "Bumped build: $currentBuild -> $nextBuild"
