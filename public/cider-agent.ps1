param([switch]$Setup, [switch]$Run, [switch]$Uninstall, [string]$Server)
$ErrorActionPreference = 'Stop'
$homeDir = Join-Path $env:LOCALAPPDATA 'MusicSync\CiderAgent'
$configPath = Join-Path $homeDir 'credentials.xml'
$agentPath = Join-Path $homeDir 'cider-agent.ps1'
$taskName = 'MusicSync Cider Agent'
$ciderBase = 'http://127.0.0.1:10767/api/v2'

function Invoke-Json($Url, $Method, $Headers, $Body, $Timeout = 120) {
    $argsMap = @{ Uri=$Url; Method=$Method; Headers=$Headers; TimeoutSec=$Timeout; MaximumRedirection=0 }
    if ($null -ne $Body) {
        $argsMap.ContentType = 'application/json'
        $argsMap.Body = ConvertTo-Json -InputObject $Body -Depth 40 -Compress
    }
    Invoke-RestMethod @argsMap
}
function Read-Cider($Path) {
    Invoke-Json ($ciderBase + $Path) 'GET' @{apptoken=$script:ciderToken} $null
}
function Write-Cider($Path, $Method, $Body) {
    Invoke-Json ($ciderBase + $Path) $Method @{apptoken=$script:ciderToken} $Body
}
function Read-All($Path) {
    $items = New-Object 'System.Collections.Generic.List[object]'
    $total = -1
    do {
        $r = Read-Cider ($Path + '?offset=' + $items.Count + '&limit=100')
        if ($null -eq $r.meta.total -or $null -eq $r.data.items) { throw 'Invalid Cider pagination response.' }
        if ($total -eq -1) { $total = [int]$r.meta.total }
        if ($total -ne [int]$r.meta.total -or [int]$r.meta.offset -ne $items.Count) { throw 'Cider library changed while reading. Retry sync.' }
        $part = @($r.data.items)
        if ($part.Count -eq 0 -and $items.Count -lt $total) { throw 'Incomplete Cider page.' }
        foreach ($item in $part) { $items.Add($item) }
        if ($items.Count -gt $total -or $total -gt 200000) { throw 'Invalid Cider item count.' }
    } while ($items.Count -lt $total)
    return ,$items.ToArray()
}
function Playlist-Path($Id) {
    if ($Id -notmatch '^[a-zA-Z0-9._:-]{1,200}$') { throw 'Invalid playlist ID.' }
    return '/playlists/' + [Uri]::EscapeDataString($Id)
}
function Library-Tracks($Id) {
    $null = Playlist-Path $Id
    return ,(Read-All ('/library/playlists/' + [Uri]::EscapeDataString($Id) + '/songs'))
}
function Check-Expected($Action) {
    $tracks = Library-Tracks $Action.playlist
    $actual = @($tracks | ForEach-Object { [string]$_.id })
    $expected = @($Action.expectedIds)
    if ($actual.Count -ne $expected.Count) { throw 'Playlist changed. Read it again before writing.' }
    for ($i=0; $i -lt $actual.Count; $i++) {
        if ($actual[$i] -cne [string]$expected[$i]) { throw 'Playlist order changed. Read it again before writing.' }
    }
    return ,$tracks
}
function Invoke-Action($a) {
    $path = $null
    if ($a.playlist) { $path = Playlist-Path $a.playlist }
    switch ($a.kind) {
        'info' { return (Read-Cider '/client/info') }
        'playlists' { return (Read-Cider ('/library/playlists?offset=' + [int]$a.offset + '&limit=' + [int]$a.limit)) }
        'songs' { return (Read-Cider ('/library/songs?offset=' + [int]$a.offset + '&limit=' + [int]$a.limit)) }
        'tracks' { return (Read-Cider ('/library' + $path + '/songs?offset=' + [int]$a.offset + '&limit=' + [int]$a.limit)) }
        'history' { return (Read-Cider ($path + '/history')) }
        'sync' {
            $songs = Read-All '/library/songs'
            $lists = Read-All '/library/playlists'
            $out = New-Object 'System.Collections.Generic.List[object]'
            foreach ($p in $lists) {
                $tracks = Library-Tracks ([string]$p.id)
                if ($null -ne $p.trackCount -and $tracks.Count -ne [int]$p.trackCount) { throw 'Playlist changed during sync. Retry.' }
                $out.Add(@{id=$p.id; name=$p.name; description=$p.description; canEdit=$p.canEdit; artwork=$p.artwork; tracks=$tracks})
            }
            return @{capturedAt=[DateTime]::UtcNow.ToString('o'); songs=$songs; playlists=$out.ToArray()}
        }
        'create' {
            $body = @{name=$a.name; allowLibraryImport=[bool]$a.allowLibraryImport}
            foreach ($key in @('description','parentId','tracks')) { if ($null -ne $a.$key) { $body[$key] = $a.$key } }
            return (Write-Cider '/playlists' 'POST' $body)
        }
        'update' {
            $body = @{}
            foreach ($key in @('name','description','isPublic')) { if ($null -ne $a.$key) { $body[$key] = $a.$key } }
            if ($body.Count -eq 0) { throw 'No metadata fields supplied.' }
            return (Write-Cider $path 'PATCH' $body)
        }
        'add' { return (Write-Cider ($path + '/tracks') 'POST' @{tracks=@($a.tracks); allowLibraryImport=[bool]$a.allowLibraryImport}) }
        'remove' {
            $before = Check-Expected $a
            $body = @{}
            foreach ($key in @('ids','indices')) { if ($null -ne $a.$key) { $body[$key] = $a.$key } }
            if ($body.Count -eq 0) { throw 'No tracks specified.' }
            $r = Write-Cider ($path + '/tracks') 'DELETE' $body
            return @{response=$r; before=$before}
        }
        'move' {
            $before = Check-Expected $a
            $r = Write-Cider ($path + '/tracks/move') 'POST' @{from=$a.from; to=$a.to}
            return @{response=$r; before=$before}
        }
        'replace' {
            $before = Check-Expected $a
            $r = Write-Cider ($path + '/tracks') 'PUT' @{tracks=@($a.tracks); expectedTrackCount=$before.Count; allowLibraryImport=[bool]$a.allowLibraryImport}
            return @{response=$r; before=$before}
        }
        'restore' {
            $before = Check-Expected $a
            $r = Write-Cider ($path + '/history/restore') 'POST' @{timestamp=$a.timestamp}
            return @{response=$r; before=$before}
        }
        default { throw 'Unsupported operation.' }
    }
}
if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host 'Scheduled task removed. Local credentials remain in the MusicSync folder. Revoke the agent in MusicSync.'
    exit
}
if ($Setup) {
    if (-not $Server) { $Server = Read-Host 'MusicSync HTTPS origin (https://music.example.org)' }
    $uri = [Uri]$Server
    if ($uri.Scheme -ne 'https' -or $uri.AbsolutePath -ne '/' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) { throw 'Use an HTTPS origin only.' }
    $Server = $uri.GetLeftPart([UriPartial]::Authority)
    $null = Invoke-Json ($ciderBase + '/client/info') 'GET' @{} $null
    Write-Host 'Approve the library permission dialog in Cider.'
    $auth = Invoke-Json ($ciderBase + '/auth/request') 'POST' @{} @{app_name='MusicSync'; scopes=@('library')} 150
    if (-not $auth.data.token -or $auth.data.scopes -notcontains 'library') { throw 'Cider library permission was not granted.' }
    $code = Read-Host 'Paste the one-time pairing code from MusicSync'
    $pair = Invoke-Json ($Server + '/cider-agent/pair') 'POST' @{} @{code=$code; label=$env:COMPUTERNAME}
    $null = New-Item -ItemType Directory -Force -Path $homeDir
    @{server=$Server; cider=($auth.data.token | ConvertTo-SecureString -AsPlainText -Force);
      music=($pair.token | ConvertTo-SecureString -AsPlainText -Force)} | Export-Clixml -Path $configPath
    if ($PSCommandPath -ne $agentPath) { Copy-Item -LiteralPath $PSCommandPath -Destination $agentPath -Force }
    $exe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $taskAction = New-ScheduledTaskAction -Execute $exe -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $agentPath + '" -Run')
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $trigger -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Write-Host 'MusicSync Cider Agent paired and started for this Windows user.'
    exit
}
if (-not $Run) { Write-Host 'Use -Setup, -Run or -Uninstall.'; exit }
$cfg = Import-Clixml -Path $configPath
function Unprotect($s) { (New-Object System.Net.NetworkCredential('', $s)).Password }
$script:ciderToken = Unprotect $cfg.cider
$headers = @{Authorization=('Bearer ' + (Unprotect $cfg.music))}
while ($true) {
    try {
        $job = Invoke-Json ($cfg.server + '/cider-agent/next') 'POST' $headers @{}
        if ($job -and $job.id) {
            $write = $job.action.kind -in @('create','update','add','remove','move','replace','restore')
            try {
                if ($write) {
                    $preimage = @{kind=$job.action.kind; capturedAt=[DateTime]::UtcNow.ToString('o')}
                    if ($job.action.playlist) {
                        $lists = Read-All '/library/playlists'
                        $playlist = @($lists | Where-Object { $_.id -ceq $job.action.playlist })
                        if ($playlist.Count -ne 1) { throw 'Playlist not found or ambiguous.' }
                        $preimage.playlist = $playlist[0]
                        $preimage.tracks = Library-Tracks $job.action.playlist
                        if ($null -ne $playlist[0].trackCount -and $preimage.tracks.Count -ne [int]$playlist[0].trackCount) { throw 'Incomplete playlist pre-image.' }
                    }
                    # Do not issue the write unless the server has saved the pre-image.
                    $null = Invoke-Json ($cfg.server + '/cider-agent/jobs/' + $job.id + '/preimage') 'POST' $headers $preimage 180
                }
                $value = Invoke-Action $job.action
                $report = @{status='done'; result=$value}
            } catch {
                # A write may have reached Cider even if its response was lost.
                $state = if ($write) { 'unknown' } else { 'failed' }
                $report = @{status=$state; result=@{error='Cider operation failed. Check Cider and agent setup before retrying.'}}
            }
            $null = Invoke-Json ($cfg.server + '/cider-agent/jobs/' + $job.id + '/result') 'POST' $headers $report 180
        }
    } catch { Start-Sleep -Seconds 10 }
    Start-Sleep -Seconds 5
}
