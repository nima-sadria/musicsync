$ErrorActionPreference = 'Stop'
$path = (Resolve-Path (Join-Path $PSScriptRoot '..\public\cider-agent.ps1')).Path
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($path,[ref]$null,[ref]$parseErrors)
if ($parseErrors.Count) { throw ($parseErrors | Out-String) }
foreach ($fn in $ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$true)) {
    Invoke-Expression $fn.Extent.Text
}
$script:writes = @()
function Read-Cider($Path) {
    if ($Path -like '/library/songs*' -or $Path -like '/library/playlists/p.1/songs*') {
        return @{data=@{items=@(@{id='i.1';name='One'},@{id='i.2';name='Two'})};meta=@{offset=0;total=2}}
    }
    if ($Path -like '/library/playlists?*') {
        return @{data=@{items=@(@{id='p.1';name='Test';trackCount=2})};meta=@{offset=0;total=1}}
    }
    return @{data=@{}}
}
function Write-Cider($Path,$Method,$Body) {
    $script:writes += @{path=$Path;method=$Method;body=$Body}
    return @{data=@{snapshotAt='2026-01-01T00:00:00Z'}}
}
$snapshot = Invoke-Action @{kind='sync'}
if ($snapshot.songs.Count -ne 2 -or $snapshot.playlists.Count -ne 1 -or $snapshot.playlists[0].tracks.Count -ne 2) { throw 'Incomplete snapshot' }
$null = Invoke-Action @{kind='replace';playlist='p.1';expectedIds=@('i.1','i.2');tracks=@(@{id='i.2';type='library-songs'});allowLibraryImport=$false}
if ($writes.Count -ne 1 -or $writes[0].method -ne 'PUT' -or $writes[0].body.expectedTrackCount -ne 2) { throw 'Invalid replace' }
try {
    $null = Invoke-Action @{kind='remove';playlist='p.1';expectedIds=@('i.2','i.1');ids=@('i.1')}
    throw 'Stale order was accepted'
} catch {
    if ($_.Exception.Message -notlike '*order changed*') { throw }
}
if ($writes.Count -ne 1) { throw 'Unexpected write' }
Write-Output 'Cider agent mock tests passed.'
