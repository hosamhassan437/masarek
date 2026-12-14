param(
  [Parameter(Mandatory = $true)][string]$ServerUrl,
  [Parameter(Mandatory = $true)][string]$Token
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$dest = Join-Path $env:LOCALAPPDATA 'MasarakSync'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force -Path $dest | Out-Null

function Say($msg) { Write-Host $msg }

# ---------- 1) Node portable ----------
$nodeExe = Join-Path $dest 'node\node.exe'
if (-not (Test-Path $nodeExe)) {
  Say 'بنزّل Node (مرة واحدة بس، حوالي 30 ميجا)...'
  $base = 'https://nodejs.org/dist/latest-v22.x/'
  $shas = (Invoke-WebRequest -UseBasicParsing ($base + 'SHASUMS256.txt')).Content
  $line = ($shas -split "`n" | Where-Object { $_ -match 'win-x64\.zip$' } | Select-Object -First 1)
  if (-not $line) { throw 'مش لاقي ملف Node لويندوز 64.' }
  $file = ($line -split '\s+')[-1].Trim()
  $zip = Join-Path $env:TEMP $file
  Invoke-WebRequest -UseBasicParsing ($base + $file) -OutFile $zip
  $tmp = Join-Path $env:TEMP 'masarak-node-extract'
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
  if (Test-Path (Join-Path $dest 'node')) { Remove-Item -Recurse -Force (Join-Path $dest 'node') }
  Move-Item $inner.FullName (Join-Path $dest 'node')
  Remove-Item -Force $zip
  Remove-Item -Recurse -Force $tmp
}
if (-not (Test-Path $nodeExe)) { throw 'تنزيل Node فشل.' }
Say ('Node جاهز: ' + (& $nodeExe -v))

# ---------- 2) نسخ الملفات ----------
foreach ($f in @('local-sync.js', 'MasarakSync.bat', 'masarak-sync.example.json', 'INSTALL-AR.txt')) {
  $src = Join-Path $here $f
  if (Test-Path $src) { Copy-Item $src (Join-Path $dest $f) -Force }
}

# ---------- 3) ملف الإعدادات ----------
$cfgPath = Join-Path $dest 'masarak-sync.json'
$cfg = [ordered]@{
  serverUrl   = $ServerUrl.Trim().TrimEnd('/')
  token       = $Token.Trim()
  delayMs     = 1500
  maxStudents = 0
}
($cfg | ConvertTo-Json) | Set-Content -Path $cfgPath -Encoding UTF8
Say ('الإعدادات اتكتبت في: ' + $cfgPath)

# ---------- 4) المهام المجدولة ----------
$bat = Join-Path $dest 'MasarakSync.bat'
try {
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $bat + '"')
  $daily = New-ScheduledTaskTrigger -Daily -At 6:00am
  $logon = New-ScheduledTaskTrigger -AtLogOn
  Register-ScheduledTask -TaskName 'MasarakSync' -Action $action -Trigger @($daily, $logon) `
    -Description 'مزامنة تقدّم QUREO — مسارك' -Force | Out-Null
  Say 'المهمة المجدولة MasarakSync اتظبطت (كل يوم 6 الصبح + أول ما تدخل الجهاز).'
} catch {
  Say 'معرفتش أعمل المهمة المجدولة من غير صلاحيات admin.'
  Say 'شغّل setup.bat تاني بالزر اليمين → Run as administrator.'
}

# ---------- 5) تجربة سريعة ----------
Say 'بجرّب الاتصال بالسيرفر...'
& $nodeExe (Join-Path $dest 'local-sync.js') check
Say ''
Say 'تمام. للتشغيل اليدوي: افتح MasarakSync.bat من نفس الفولدر.'
