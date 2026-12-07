param([Parameter(Mandatory=$true)][string]$Root)

$ErrorActionPreference = 'Stop'
$rootPath = [System.IO.Path]::GetFullPath($Root).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
$url = "http://127.0.0.1:$port/"

Write-Host "Bizom Field Pulse is running from: $rootPath"
Write-Host "Data is loaded from the data folder beside this launcher."
Write-Host "Opening $url"
Write-Host 'Leave this window open while using the dashboard. Press Ctrl+C to stop it.'
Start-Process $url

$contentTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'
  '.csv' = 'text/csv; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg' = 'image/svg+xml'
  '.png' = 'image/png'
}
$rootPrefix = $rootPath
function Read-SharedBytes([string]$Path) {
  $lastError = $null
  for ($attempt = 0; $attempt -lt 4; $attempt++) {
    try {
      $fileStream = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
      try {
        $memory = [System.IO.MemoryStream]::new()
        $fileStream.CopyTo($memory)
        return $memory.ToArray()
      } finally {
        $fileStream.Dispose()
        if ($memory) { $memory.Dispose() }
      }
    } catch {
      $lastError = $_.Exception
      Start-Sleep -Milliseconds (150 * ($attempt + 1))
    }
  }
  throw $lastError
}

function Send-JsonResponse($stream, [int]$statusCode, [string]$statusText, [string]$jsonText) {
  $resBytes = [System.Text.Encoding]::UTF8.GetBytes($jsonText)
  $headText = "HTTP/1.1 $statusCode $statusText`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
  $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
  $stream.Write($headBytes, 0, $headBytes.Length)
  $stream.Write($resBytes, 0, $resBytes.Length)
  $stream.Flush()
}

function Invoke-GeminiNode([string]$scriptPath, [string]$flag, [byte[]]$stdinBytes) {
  $psi = [System.Diagnostics.ProcessStartInfo]::new('node', "`"$scriptPath`" $flag")
  $psi.WorkingDirectory = $rootPath
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = ($null -ne $stdinBytes)
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  $proc = [System.Diagnostics.Process]::Start($psi)
  if ($null -ne $stdinBytes) {
    $proc.StandardInput.BaseStream.Write($stdinBytes, 0, $stdinBytes.Length)
    $proc.StandardInput.BaseStream.Flush()
    $proc.StandardInput.Close()
  }
  $out = $proc.StandardOutput.ReadToEnd()
  $err = $proc.StandardError.ReadToEnd()
  $proc.WaitForExit()
  if ([string]::IsNullOrWhiteSpace($out)) {
    return (@{ ok = $false; error = $(if ($err) { $err } else { "Gemini service exited with code $($proc.ExitCode)" }) } | ConvertTo-Json -Compress)
  }
  return $out
}

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $stream = $client.GetStream()
      
      # Read HTTP request header bytes until \r\n\r\n
      $headerBytes = [System.Collections.Generic.List[byte]]::new()
      $b1 = 0; $b2 = 0; $b3 = 0; $b4 = 0
      while ($true) {
        $b = $stream.ReadByte()
        if ($b -lt 0) { break }
        $headerBytes.Add([byte]$b)
        $b1 = $b2; $b2 = $b3; $b3 = $b4; $b4 = $b
        if ($b1 -eq 13 -and $b2 -eq 10 -and $b3 -eq 13 -and $b4 -eq 10) { break }
      }
      
      if ($headerBytes.Count -eq 0) { continue }
      
      $headerText = [System.Text.Encoding]::ASCII.GetString($headerBytes.ToArray())
      $headerLines = $headerText -split "\r?\n"
      $requestLine = $headerLines[0]
      $method = 'GET'
      $requestPath = '/'
      if ($requestLine) {
        $parts = $requestLine.Split(' ')
        if ($parts.Length -ge 2) { $method = $parts[0].ToUpperInvariant(); $requestPath = $parts[1].Split('?')[0] }
      }
      
      $headers = @{}
      for ($i = 1; $i -lt $headerLines.Length; $i++) {
        $colon = $headerLines[$i].IndexOf(':')
        if ($colon -gt 0) {
          $hName = $headerLines[$i].Substring(0, $colon).Trim().ToLowerInvariant()
          $hVal = $headerLines[$i].Substring($colon + 1).Trim()
          $headers[$hName] = $hVal
        }
      }
      
      $contentLength = 0
      if ($headers.ContainsKey('content-length')) {
        [int]::TryParse($headers['content-length'], [ref]$contentLength) | Out-Null
      }
      
      $bodyBytes = [byte[]]::new($contentLength)
      $totalRead = 0
      while ($totalRead -lt $contentLength) {
        $read = $stream.Read($bodyBytes, $totalRead, $contentLength - $totalRead)
        if ($read -le 0) { break }
        $totalRead += $read
      }
      
      # Handle CORS preflight OPTIONS
      if ($method -eq 'OPTIONS') {
        $optHeaders = "HTTP/1.1 204 No Content`r`nAccess-Control-Allow-Origin: *`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`nAccess-Control-Allow-Headers: Content-Type`r`nContent-Length: 0`r`nConnection: close`r`n`r`n"
        $optBytes = [System.Text.Encoding]::ASCII.GetBytes($optHeaders)
        $stream.Write($optBytes, 0, $optBytes.Length)
        $stream.Flush()
        continue
      }
      
      # Handle GET /api/gemini-status -> check @google/genai SDK & key readiness (never returns key)
      if ($method -eq 'GET' -and $requestPath -eq '/api/gemini-status') {
        $gScript = [System.IO.Path]::Combine($rootPath, 'automation', 'gemini-service.js')
        $resJson = Invoke-GeminiNode -scriptPath $gScript -flag '--status' -stdinBytes $null
        Send-JsonResponse $stream 200 'OK' $resJson
        continue
      }

      # Handle POST /api/gemini -> forward prompt + live context to Node @google/genai SDK
      if ($method -eq 'POST' -and $requestPath -eq '/api/gemini') {
        try {
          $gScript = [System.IO.Path]::Combine($rootPath, 'automation', 'gemini-service.js')
          $resJson = Invoke-GeminiNode -scriptPath $gScript -flag '--stdin' -stdinBytes $bodyBytes
          Send-JsonResponse $stream 200 'OK' $resJson
        } catch {
          $errJson = (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress)
          Send-JsonResponse $stream 500 'Internal Server Error' $errJson
        }
        continue
      }

      # Handle POST /api/gemini-save-key -> save API key into local git-ignored .env
      if ($method -eq 'POST' -and $requestPath -eq '/api/gemini-save-key') {
        try {
          $gScript = [System.IO.Path]::Combine($rootPath, 'automation', 'gemini-service.js')
          $resJson = Invoke-GeminiNode -scriptPath $gScript -flag '--save-key' -stdinBytes $bodyBytes
          Send-JsonResponse $stream 200 'OK' $resJson
        } catch {
          $errJson = (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress)
          Send-JsonResponse $stream 400 'Bad Request' $errJson
        }
        continue
      }

      # Handle GET/POST /api/lms-* -> EZE LMS WordPress API proxy & report persistence
      if ($method -eq 'GET' -and $requestPath -eq '/api/lms-status') {
        $lScript = [System.IO.Path]::Combine($rootPath, 'automation', 'lms-service.js')
        $resJson = Invoke-GeminiNode -scriptPath $lScript -flag '--status' -stdinBytes $null
        Send-JsonResponse $stream 200 'OK' $resJson
        continue
      }
      if ($method -eq 'POST' -and ($requestPath -eq '/api/lms-save-config' -or $requestPath -eq '/api/lms-sync' -or $requestPath -eq '/api/lms-manage-user' -or $requestPath -eq '/api/lms-bulk-manage' -or $requestPath -eq '/api/lms-parse-xlsx' -or $requestPath -eq '/api/lms-save-report')) {
        try {
          $lScript = [System.IO.Path]::Combine($rootPath, 'automation', 'lms-service.js')
          $flag = switch ($requestPath) {
            '/api/lms-save-config' { '--save-config' }
            '/api/lms-sync'        { '--sync' }
            '/api/lms-manage-user' { '--manage-user' }
            '/api/lms-bulk-manage' { '--bulk-manage' }
            '/api/lms-parse-xlsx'  { '--parse-xlsx' }
            '/api/lms-save-report' { '--save-report' }
          }
          $resJson = Invoke-GeminiNode -scriptPath $lScript -flag $flag -stdinBytes $bodyBytes
          Send-JsonResponse $stream 200 'OK' $resJson
        } catch {
          $errJson = (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress)
          Send-JsonResponse $stream 400 'Bad Request' $errJson
        }
        continue
      }

      # Handle GET /api/automation-logs -> return latest Playwright run log & JSON summary
      if ($method -eq 'GET' -and $requestPath -eq '/api/automation-logs') {
        $latestJsonPath = [System.IO.Path]::Combine($rootPath, 'automation', 'logs', 'latest_run.json')
        $resJson = '{"ok":true,"hasRun":false}'
        if ([System.IO.File]::Exists($latestJsonPath)) {
          $resJson = [System.IO.File]::ReadAllText($latestJsonPath, [System.Text.Encoding]::UTF8)
        }
        $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
        $headText = "HTTP/1.1 200 OK`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
        $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
        $stream.Write($headBytes, 0, $headBytes.Length)
        $stream.Write($resBytes, 0, $resBytes.Length)
        $stream.Flush()
        continue
      }

      # Handle POST /api/run-bizom-sync -> run Playwright Bizom 8-report auto-sync & loader
      if ($method -eq 'POST' -and $requestPath -eq '/api/run-bizom-sync') {
        try {
          $jsonStr = [System.Text.Encoding]::UTF8.GetString($bodyBytes)
          $reqObj = $jsonStr | ConvertFrom-Json
          $fromDt = [string]$reqObj.fromDate
          $toDt = [string]$reqObj.toDate
          if ($fromDt -notmatch '^\d{4}-\d{2}-\d{2}$') { throw 'Invalid fromDate (expected YYYY-MM-DD)' }
          if ($toDt -notmatch '^\d{4}-\d{2}-\d{2}$') { throw 'Invalid toDate (expected YYYY-MM-DD)' }

          $allowedZones = @('East', 'North', 'South', 'West')
          $zoneList = @()
          foreach ($z in ($reqObj.zones -split ',')) {
            $zt = $z.Trim()
            if ($allowedZones -contains $zt) { $zoneList += $zt }
          }
          if ($zoneList.Count -eq 0) { $zoneList = $allowedZones }
          $zonesArg = ($zoneList -join ',')

          $repArg = 'all'
          if ($reqObj.reports -and ([string]$reqObj.reports -match '^[a-zA-Z0-9,]+$')) {
            $repArg = [string]$reqObj.reports
          }

          $scriptPath = [System.IO.Path]::Combine($rootPath, 'automation', 'bizom-sync.js')
          $argList = @($scriptPath, '--from', $fromDt, '--to', $toDt, '--zones', $zonesArg, '--reports', $repArg, '--yes')
          if ($reqObj.noSupabase) { $argList += '--no-supabase' }
          if ($reqObj.useCdp) { $argList += '--cdp' }

          Write-Host "[Playwright Sync] Starting Bizom auto-download ($fromDt -> $toDt | Zones: $zonesArg)..." -ForegroundColor Cyan
          $psi = [System.Diagnostics.ProcessStartInfo]::new('node', ($argList | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }) -join ' ')
          $psi.WorkingDirectory = $rootPath
          $psi.UseShellExecute = $false
          $psi.RedirectStandardOutput = $true
          $psi.RedirectStandardError = $true
          $proc = [System.Diagnostics.Process]::Start($psi)
          $stdOut = $proc.StandardOutput.ReadToEnd()
          $stdErr = $proc.StandardError.ReadToEnd()
          $proc.WaitForExit()

          $latestJsonPath = [System.IO.Path]::Combine($rootPath, 'automation', 'logs', 'latest_run.json')
          $summaryObj = $null
          if ([System.IO.File]::Exists($latestJsonPath)) {
            $summaryObj = [System.IO.File]::ReadAllText($latestJsonPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
          }
          $resObj = @{ ok = ($proc.ExitCode -eq 0); exitCode = $proc.ExitCode; summary = $summaryObj; output = $stdOut; error = $stdErr }
          $resJson = $resObj | ConvertTo-Json -Depth 6 -Compress
          $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
          $headText = "HTTP/1.1 200 OK`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nConnection: close`r`n`r`n"
          $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
          $stream.Write($headBytes, 0, $headBytes.Length)
          $stream.Write($resBytes, 0, $resBytes.Length)
          $stream.Flush()
        } catch {
          $errObj = @{ ok = $false; error = $_.Exception.Message }
          $resJson = $errObj | ConvertTo-Json -Compress
          $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
          $headText = "HTTP/1.1 400 Bad Request`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nConnection: close`r`n`r`n"
          $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
          $stream.Write($headBytes, 0, $headBytes.Length)
          $stream.Write($resBytes, 0, $resBytes.Length)
          $stream.Flush()
        }
        continue
      }

      # Handle POST /api/save-file or /api/upload to override files in the Data folder
      if ($method -eq 'POST' -and ($requestPath -eq '/api/save-file' -or $requestPath -eq '/api/upload' -or $requestPath -eq '/api/save-data-file')) {
        $jsonStr = [System.Text.Encoding]::UTF8.GetString($bodyBytes)
        $dataDir = [System.IO.Path]::Combine($rootPath, 'data')
        if (-not [System.IO.Directory]::Exists($dataDir)) {
          [System.IO.Directory]::CreateDirectory($dataDir) | Out-Null
        }
        
        $savedFiles = @()
        try {
          $payload = $jsonStr | ConvertFrom-Json
          $fileItems = @()
          if ($payload.files) {
            $fileItems = $payload.files
          } elseif ($payload.filename -and $payload.content) {
            $fileItems = @($payload)
          }
          
          foreach ($item in $fileItems) {
            $rawName = [System.IO.Path]::GetFileName($item.filename)
            if (-not [string]::IsNullOrWhiteSpace($rawName)) {
              $dest = [System.IO.Path]::Combine($dataDir, $rawName)
              [System.IO.File]::WriteAllText($dest, $item.content, [System.Text.Encoding]::UTF8)
              $savedFiles += $rawName
              Write-Host "[Data Override] Saved $rawName to data/ folder ($($item.content.Length) chars)" -ForegroundColor Green
              
              # Mirror Teritary_Sales.csv / Tertiary_Sales.csv if applicable
              if ($rawName.Equals('Teritary_Sales.csv', [System.StringComparison]::OrdinalIgnoreCase)) {
                $alt = [System.IO.Path]::Combine($dataDir, 'Tertiary_Sales.csv')
                if ([System.IO.File]::Exists($alt)) {
                  [System.IO.File]::WriteAllText($alt, $item.content, [System.Text.Encoding]::UTF8)
                }
              } elseif ($rawName.Equals('Tertiary_Sales.csv', [System.StringComparison]::OrdinalIgnoreCase)) {
                $alt = [System.IO.Path]::Combine($dataDir, 'Teritary_Sales.csv')
                if ([System.IO.File]::Exists($alt)) {
                  [System.IO.File]::WriteAllText($alt, $item.content, [System.Text.Encoding]::UTF8)
                }
              }
            }
          }
          
          $resObj = @{ ok = $true; saved = $savedFiles; count = $savedFiles.Count; message = "Data folder updated successfully" }
          $resJson = $resObj | ConvertTo-Json -Compress
          $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
          $headText = "HTTP/1.1 200 OK`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nConnection: close`r`n`r`n"
          $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
          $stream.Write($headBytes, 0, $headBytes.Length)
          $stream.Write($resBytes, 0, $resBytes.Length)
          $stream.Flush()
        } catch {
          $errObj = @{ ok = $false; error = $_.Exception.Message }
          $resJson = $errObj | ConvertTo-Json -Compress
          $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
          $headText = "HTTP/1.1 400 Bad Request`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($resBytes.Length)`r`nConnection: close`r`n`r`n"
          $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headText)
          $stream.Write($headBytes, 0, $headBytes.Length)
          $stream.Write($resBytes, 0, $resBytes.Length)
          $stream.Flush()
        }
        continue
      }
      
      $relative = [System.Uri]::UnescapeDataString($requestPath.TrimStart('/'))
      if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }
      $candidate = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($rootPath, $relative.Replace('/', [System.IO.Path]::DirectorySeparatorChar)))
      $status = '200 OK'
      $contentType = 'application/octet-stream'
      if (-not $candidate.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        $status = '403 Forbidden'
        $body = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
        $contentType = 'text/plain; charset=utf-8'
      } elseif (-not [System.IO.File]::Exists($candidate)) {
        $parent = [System.IO.Path]::GetDirectoryName($candidate)
        $leaf = [System.IO.Path]::GetFileName($candidate)
        $cleanLeaf = $leaf -replace '[_\-\s]', ''
        $found = $null
        if ([System.IO.Directory]::Exists($parent)) {
          $dirFiles = [System.IO.Directory]::GetFiles($parent)
          foreach ($f in $dirFiles) {
            $fLeaf = [System.IO.Path]::GetFileName($f)
            if ($fLeaf.Equals($leaf, [System.StringComparison]::OrdinalIgnoreCase) -or ($fLeaf -replace '[_\-\s]', '').Equals($cleanLeaf, [System.StringComparison]::OrdinalIgnoreCase)) {
              $found = $f
              break
            }
          }
        }
        if ($found) {
          $candidate = $found
        } else {
          $status = '404 Not Found'
          $body = [System.Text.Encoding]::UTF8.GetBytes('Not found')
          $contentType = 'text/plain; charset=utf-8'
        }
      }
      if ($status -eq '200 OK') {
        $body = Read-SharedBytes $candidate
        $extension = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
        if ($contentTypes.ContainsKey($extension)) { $contentType = $contentTypes[$extension] }
      }
      $headers = "HTTP/1.1 $status`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: $contentType`r`nContent-Length: $($body.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
      $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headers)
      $stream.Write($headerBytes, 0, $headerBytes.Length)
      if ($method -ne 'HEAD' -and $body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
      $stream.Flush()
    } catch {
      Write-Host "Request could not be served: $($_.Exception.Message)"
      try {
        $body = [System.Text.Encoding]::UTF8.GetBytes('The local server could not read this file.')
        $headers = "HTTP/1.1 503 Service Unavailable`r`nAccess-Control-Allow-Origin: *`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
        $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headers)
        $stream.Write($headerBytes, 0, $headerBytes.Length)
        $stream.Write($body, 0, $body.Length)
        $stream.Flush()
      } catch { }
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
