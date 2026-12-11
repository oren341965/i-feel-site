param([Parameter(Mandatory)][int]$NodeProcessId)
$ErrorActionPreference = 'Stop'
# Read only the existing task and this launcher's ancestry. The immediate
# launcher's arguments are compared locally and never exported or persisted.
$chain = @()
$launcherCommandLine = ''
$nextProcess = $NodeProcessId
for ($index = 0; $index -lt 32 -and $nextProcess -gt 0; $index++) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$nextProcess"
    if (-not $process) { break }
    if (@($chain | Where-Object { $_.pid -eq $nextProcess }).Count) { break }
    if ($index -eq 1) { $launcherCommandLine = [string]$process.CommandLine }
    $chain += [ordered]@{ pid = [int]$process.ProcessId; parentPid = [int]$process.ParentProcessId
        name = [string]$process.Name; createdAt = $process.CreationDate.ToUniversalTime().ToString('o') }
    $nextProcess = [int]$process.ParentProcessId
}
$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
$path = '\I Feel AI Sales Manager - Morning Read Only'
$task = $service.GetFolder('\').GetTask($path)
$instances = @()
$running = $service.GetRunningTasks(0)
for ($index = 1; $index -le $running.Count; $index++) {
    $instance = $running.Item($index)
    if ($instance.Path -ceq $path) {
        $instances += [ordered]@{ path = $instance.Path; instanceGuid = $instance.InstanceGuid
            enginePid = [int]$instance.EnginePID; state = [int]$instance.State }
    }
}
$actions = @()
foreach ($action in $task.Definition.Actions) {
    $actions += [ordered]@{ path = $action.Path; arguments = $action.Arguments }
}
$launcherMatchesAction = $false
if ($actions.Count -eq 1 -and $launcherCommandLine) {
    $actual = @([regex]::Matches($launcherCommandLine, '"[^"]*"|\S+') | ForEach-Object { $_.Value.Trim('"') })
    $expected = @([regex]::Matches($actions[0].arguments, '"[^"]*"|\S+') | ForEach-Object { $_.Value.Trim('"') })
    if ($actual.Count -eq $expected.Count + 1 -and
        [IO.Path]::GetFileName($actual[0]) -ieq [IO.Path]::GetFileName($actions[0].path)) {
        $launcherMatchesAction = $true
        for ($index = 0; $index -lt $expected.Count; $index++) {
            if ($actual[$index + 1] -ine $expected[$index]) { $launcherMatchesAction = $false; break }
        }
    }
}
[ordered]@{ observedAt = (Get-Date).ToUniversalTime().ToString('o'); nodePid = $NodeProcessId
    chain = $chain; taskPath = $path; lastRunAt = $task.LastRunTime.ToUniversalTime().ToString('o')
    instances = $instances; actions = $actions; launcherMatchesAction = $launcherMatchesAction } | ConvertTo-Json -Depth 8 -Compress
