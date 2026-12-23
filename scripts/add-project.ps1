# Puts a Unity WebGL build on the site: as a new project, or as the new build of a project that is already there.
#
# Easiest: drag Unity's export folder (the one with "Build" in it) onto add-project.cmd and answer the questions.
# Without questions, from the repo folder:
#   powershell -ExecutionPolicy Bypass -File scripts/add-project.ps1 -Source "C:\Exports\WebGL" -Name "AI Sound" -Description "Text on the card" -Cover "C:\Pictures\sound.jpg"
# If -Name is a project that is already on the site, its build is replaced and its card stays the same.
param([string]$Source, [string]$Name, [string]$Description, [string]$Cover)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$projectsFolder = Join-Path $root "dist\projects"
$listPath = Join-Path $root "dist\projects.json"
$askQuestions = -not $Name
$pictureTypes = ".jpg", ".jpeg", ".png", ".webp"

function Stop-WithMessage($message) {
    Write-Host $message -ForegroundColor Red
    exit 1
}

# Dragging a file into the window types its path, in quotes if it has spaces.
function Read-DraggedPath($question) { (Read-Host $question).Trim().Trim('"') }

function Test-Picture($path) {
    (Test-Path -LiteralPath $path -PathType Leaf) -and $pictureTypes -contains [IO.Path]::GetExtension($path).ToLower()
}

# "Newton's Cells & Organelles" becomes "newtons-cells-organelles", for the folder name and the web address.
function ConvertTo-Id($text) {
    $withoutAccents = $text.Normalize([Text.NormalizationForm]::FormD) -replace '\p{M}', ''
    ($withoutAccents.ToLowerInvariant() -replace "['$([char]0x2019)]", '' -replace '[^a-z0-9]+', '-').Trim('-')
}

# ConvertTo-Json in Windows PowerShell writes ' and & as \u0027 and \u0026, and people edit these files by hand.
function ConvertTo-JsonText($value) {
    if ($value -isnot [string]) { return ConvertTo-Json $value -Compress -Depth 10 }
    '"' + ($value -replace '\\', '\\' -replace '"', '\"' -replace '[\x00-\x1f]', ' ') + '"'
}

function ConvertTo-JsonObject($object, $indent = "") {
    $lines = $object.PSObject.Properties | ForEach-Object { "$indent  $(ConvertTo-JsonText $_.Name): $(ConvertTo-JsonText $_.Value)" }
    "$indent{`n$($lines -join ",`n")`n$indent}"
}

# No byte-order mark: Node's JSON.parse (the deploy check) rejects one.
function Write-TextFile($path, $text) { [IO.File]::WriteAllText($path, "$text`n", (New-Object Text.UTF8Encoding $false)) }

# --- Find the build -------------------------------------------------------------------------------------------------

if (-not $Source) { $Source = Read-DraggedPath "Drag Unity's WebGL export folder here and press Enter" }
$Source = $Source.Trim().Trim('"')
if (-not $Source) { Stop-WithMessage "No folder given." }

$build = @([IO.Path]::Combine($Source, "Build"), $Source) | Where-Object {
    (Test-Path -LiteralPath $_ -PathType Container) -and (Get-ChildItem -LiteralPath $_ -Filter *.loader.js -File)
} | Select-Object -First 1
if (-not $build) {
    Stop-WithMessage "No Unity WebGL build in '$Source'.`nPick the folder Unity exported to: it has a Build folder with a .loader.js file in it (Unity 2020 or newer)."
}
$build = (Get-Item -LiteralPath $build).FullName
$export = Split-Path -Parent $build

# An export folder can still hold files of older builds. The newest data file shows which build to take: use the files
# named like it, or simply the newest ones when Unity named the files as hashes.
$files = Get-ChildItem -LiteralPath $build -File | Where-Object { $_.Name -notmatch '\.part\d+$' } | Sort-Object LastWriteTime -Descending
$data = $files | Where-Object { $_.Name -like "*.data*" } | Select-Object -First 1
$prefix = if ($data) { $data.Name -replace '\.data(\.\w+)?$', '.' } else { "" }
function Find-BuildFile($pattern) {
    $candidates = $files | Where-Object { $_.Name -like $pattern }
    @(@($candidates | Where-Object { $_.Name.StartsWith($prefix) }) + @($candidates))[0]
}
$parts = [ordered]@{
    dataUrl      = $data
    frameworkUrl = Find-BuildFile "*.framework.js*"
    codeUrl      = Find-BuildFile "*.wasm*"
    loaderUrl    = Find-BuildFile "*.loader.js"
}
$kinds = @{ dataUrl = ".data"; frameworkUrl = ".framework.js"; codeUrl = ".wasm"; loaderUrl = ".loader.js" }
$missing = @($parts.Keys | Where-Object { -not $parts[$_] } | ForEach-Object { $kinds[$_] })
if ($missing) { Stop-WithMessage "The build in '$build' is not complete. It has no $($missing -join ' or ') file, so build it again in Unity." }
if ($parts.Values | Where-Object { $_.Extension -eq ".br" }) {
    Stop-WithMessage "This build uses Brotli compression, which this site can't open.`nIn Unity, tick Project Settings > Player > Publishing Settings > Decompression Fallback and build again."
}

# A big data file gets split into parts further down, but other big files can't be.
$assets = Join-Path $export "StreamingAssets"
if (Test-Path -LiteralPath $assets) {
    $tooBig = @(Get-ChildItem -LiteralPath $assets -Recurse -File | Where-Object { $_.Length -ge 100MB })
    if ($tooBig) { Stop-WithMessage "GitHub refuses files of 100 MB or more. Make these smaller and build again:`n  $($tooBig.FullName -join "`n  ")" }
}

# --- Choose the project ---------------------------------------------------------------------------------------------

$list = [IO.File]::ReadAllText($listPath) | ConvertFrom-Json
$projects = @($list | Where-Object { $_ })
$project = $null

if ($askQuestions) {
    $exportPage = Join-Path $export "index.html"
    $suggestion = "New project"
    if ((Test-Path -LiteralPath $exportPage) -and ([IO.File]::ReadAllText($exportPage) -match 'productName:\s*"([^"]+)"')) {
        $suggestion = $Matches[1] -replace '_', ' '
    }

    if ($projects) {
        Write-Host "`nProjects on the site:"
        for ($i = 0; $i -lt $projects.Count; $i++) { Write-Host "  $($i + 1). $($projects[$i].title)" }
        Write-Host "`nTo replace the build of one of these, type its number. To add a new project, type its name."
    }
    $Name = (Read-Host "Project [$suggestion]").Trim()
    if (-not $Name) { $Name = $suggestion }
    if ($Name -match '^\d{1,3}$' -and [int]$Name -ge 1 -and [int]$Name -le $projects.Count) { $project = $projects[[int]$Name - 1] }
}

$id = ConvertTo-Id $Name
if (-not $project) { $project = $projects | Where-Object { $_.title -eq $Name -or ($id -and $_.id -eq $id) } | Select-Object -First 1 }
$isNew = -not $project

if ($isNew) {
    # A name without any Latin letters or digits leaves no id, so number the project instead.
    for ($n = 1; -not $id; $n++) { if ($projects.id -notcontains "project-$n") { $id = "project-$n" } }

    if ($askQuestions) {
        $Description = (Read-Host "Short text for the card (Enter to skip)").Trim()
        do {
            $Cover = Read-DraggedPath "Picture for the card: drag an image here (Enter to skip)"
            $isFine = -not $Cover -or (Test-Picture $Cover)
            if (-not $isFine) { Write-Host "That is not a $($pictureTypes -join ', ') file. Try again." -ForegroundColor Yellow }
        } until ($isFine)
    }
    $project = [pscustomobject][ordered]@{ id = $id; title = $Name }
}
if ($Cover -and -not (Test-Picture $Cover)) { Stop-WithMessage "The picture '$Cover' was not found, or is not a $($pictureTypes -join ', ') file." }

# --- Copy it in -----------------------------------------------------------------------------------------------------

$target = Join-Path $projectsFolder $project.id
New-Item -ItemType Directory -Force $target | Out-Null

# Copies next to the old folder first, so a copy that fails halfway leaves the old build working.
function Update-Folder($name, [scriptblock]$copyTo) {
    $folder = Join-Path $target $name
    $incoming = "$folder.new"
    if (Test-Path -LiteralPath $incoming) { Remove-Item -LiteralPath $incoming -Recurse -Force }
    New-Item -ItemType Directory $incoming | Out-Null
    & $copyTo $incoming
    if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    Rename-Item -LiteralPath $incoming $name
}

$config = [ordered]@{}
foreach ($key in $parts.Keys) {
    # Characters such as # and % would break the file's web address.
    $config[$key] = "./Build/" + ($parts[$key].Name -replace '[^A-Za-z0-9._ -]', '-')
}

# Someone may have copied the export into the project's folder by hand. Then the files are already in place.
if ($export -ne $target) {
    Write-Host "Copying the build..."
    Update-Folder "Build" {
        param($folder)
        foreach ($key in $parts.Keys) { Copy-Item -LiteralPath $parts[$key].FullName (Join-Path $folder (Split-Path -Leaf $config[$key])) }
    }
    if (Test-Path -LiteralPath $assets) {
        Update-Folder "StreamingAssets" { param($folder) Get-ChildItem -LiteralPath $assets -Force | Copy-Item -Destination $folder -Recurse }
    } elseif (Test-Path -LiteralPath (Join-Path $target "StreamingAssets")) {
        Remove-Item -LiteralPath (Join-Path $target "StreamingAssets") -Recurse -Force
    }
}

# Every project gets the same productVersion on purpose: Unity's loader deletes its saved downloads of any other
# version, so with different ones, visitors would download a project again each time they switch.
$config.streamingAssetsUrl = "StreamingAssets"
$config.companyName = "Metabook"
$config.productName = "Metabook AI"
$config.productVersion = "1.0"
Write-TextFile (Join-Path $target "unity-config.json") (ConvertTo-JsonObject ([pscustomobject]$config))

# GitHub refuses files of 100 MB or more, so a bigger data file goes in as parts. player.js joins them in the browser.
if ($data.Length -ge 100MB) {
    & (Join-Path $PSScriptRoot "split-unity-data.ps1") -Project $project.id
    if ($LASTEXITCODE) { exit 1 }
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot "project-page.html") (Join-Path $target "index.html")

if ($Description) { $project | Add-Member -Force -NotePropertyName description -NotePropertyValue $Description }
if ($Cover) {
    $coverName = "cover" + [IO.Path]::GetExtension($Cover).ToLower()
    $coverPath = Join-Path $target $coverName
    if ((Get-Item -LiteralPath $Cover).FullName -ne $coverPath) {
        Get-ChildItem -LiteralPath $target -File | Where-Object { $_.BaseName -eq "cover" } | Remove-Item
        Copy-Item -LiteralPath $Cover $coverPath
    }
    $project | Add-Member -Force -NotePropertyName cover -NotePropertyValue $coverName
}

if ($isNew) { $projects += $project }
Write-TextFile $listPath ("[`n" + (($projects | ForEach-Object { ConvertTo-JsonObject $_ "  " }) -join ",`n") + "`n]")

$size = [math]::Round((Get-ChildItem -LiteralPath $target -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "`n$(if ($isNew) { "Added" } else { "Updated" }) '$($project.title)' in dist/projects/$($project.id) ($size MB)." -ForegroundColor Green
Write-Host "Commit and push to put it on the website."
