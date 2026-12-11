param([Parameter(Mandatory)][int]$NodeProcessId)
$ErrorActionPreference = 'Stop'
# Read only the existing task and this launcher's ancestry. No command lines,
# tokens, event-log configuration or other tasks are exported.
$chain = @()
$nextProcess = $NodeProcessId
for ($index = 0; $index -lt 32 -and $nextProcess -gt 0; $index++) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$nextProcess"
    if (-not $process) { break }
    if (@($chain | Where-Object { $_.pid -eq $nextProcess }).Count) { break }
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
[ordered]@{ observedAt = (Get-Date).ToUniversalTime().ToString('o'); nodePid = $NodeProcessId
    chain = $chain; taskPath = $path; lastRunAt = $task.LastRunTime.ToUniversalTime().ToString('o')
    instances = $instances; actions = $actions } | ConvertTo-Json -Depth 8 -Compress
