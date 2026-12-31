# Goes through the windows of the installer like a person would, and takes a picture
# of each one. It uses the real folders of the user, so it only runs in CI.
param([string]$Spanish, [string]$English, [string]$Pictures)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'It installs Tamarindo, so it only runs in CI' }

Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr size, StringBuilder text);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string text);
  public static string Text(IntPtr window) { var text = new StringBuilder(4000); SendMessage(window, 13, (IntPtr)4000, text); return text.ToString(); }
  public static List<IntPtr> Of(uint process) {
    var found = new List<IntPtr>();
    EnumWindows((window, data) => { uint owner; GetWindowThreadProcessId(window, out owner); if (owner == process && IsWindowVisible(window) && Text(window) != "") found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
  public static string AllText(IntPtr window) {
    var all = new StringBuilder(Text(window));
    EnumChildWindows(window, (child, data) => { if (IsWindowVisible(child)) all.Append("\n").Append(Text(child)); return true; }, IntPtr.Zero);
    return all.ToString();
  }
}
'@
New-Item -ItemType Directory -Force $Pictures | Out-Null

function Save-Picture($name) {
  Start-Sleep -Milliseconds 700
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $image = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  $graphics = [System.Drawing.Graphics]::FromImage($image)
  $graphics.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
  $image.Save((Join-Path $Pictures "$name.png"))
}

# Waits for a window of the installer with this text, and gives it back.
function Wait-Text($process, $text, $seconds = 90) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    foreach ($window in [Win]::Of($process.Id)) {
      if ([Win]::AllText($window).Contains($text)) { return $window }
    }
    Start-Sleep -Milliseconds 200
  }
  $seen = [Win]::Of($process.Id) | ForEach-Object { [Win]::AllText($_) }
  Save-Picture 'failure'
  throw "The installer did not show '$text'. It shows: $seen"
}

function Push-Button($window, $id) {
  $button = [Win]::GetDlgItem($window, $id)
  if (-not [Win]::IsWindowEnabled($button)) { throw "The button $id is off" }
  [Win]::PostMessage($window, 0x111, [IntPtr]$id, $button) | Out-Null
}

function Test-Install($window) { [Win]::IsWindowEnabled([Win]::GetDlgItem($window, 1)) }

# "Check again" has no fixed number, so it looks for its text.
function Push-CheckAgain($window) {
  $button = [Win]::FindWindowEx([Win]::FindWindowEx($window, [IntPtr]::Zero, '#32770', $null), [IntPtr]::Zero, 'Button', 'Check again')
  if ($button -eq [IntPtr]::Zero) { throw 'There is no button to check again' }
  [Win]::PostMessage($button, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
}

function Test-Health {
  try { (Invoke-WebRequest http://127.0.0.1:4780/health -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false }
}

function Start-Installer($path) {
  $process = Start-Process -PassThru $path
  # It keeps the handle, which the exit code needs later.
  $null = $process.Handle
  $process
}

$folder = Join-Path $env:LOCALAPPDATA 'Programs\Tamarindo'
try {
  # A folder where nobody can write. Nothing gets installed.
  New-Item -ItemType Directory -Force $folder | Out-Null
  icacls $folder /deny "${env:USERNAME}:(W)" | Out-Null
  $setup = Start-Installer $English
  try {
    Push-Button (Wait-Text $setup 'Meet Tamarindo') 1
    $window = Wait-Text $setup 'It cannot be installed yet.'
    Save-Picture 'en-0-blocked'
    if (Test-Install $window) { throw 'It lets you install without permission to write' }
    # Going back and forward does not skip the check.
    Push-Button $window 3
    Push-Button (Wait-Text $setup 'Meet Tamarindo') 1
    $window = Wait-Text $setup 'It cannot be installed yet.'
    if (Test-Install $window) { throw 'Going back lets you install without permission' }
  } finally {
    icacls $folder /remove:d $env:USERNAME | Out-Null
  }
  Push-CheckAgain $window
  $window = Wait-Text $setup 'Everything is ready.'
  if (-not (Test-Install $window)) { throw 'It does not let you install after checking again' }
  Push-Button $window 2
  # A question about reporting would keep it open.
  if (-not $setup.WaitForExit(10000)) { Save-Picture 'failure'; throw 'It did not end after Cancel' }
  if (Test-Path "$folder\Tamarindo.exe") { throw 'It installed something' }
  Write-Output 'ok: does not install when it cannot, checks again and can be cancelled'

  # The first installation, in Spanish.
  $setup = Start-Installer $Spanish
  $window = Wait-Text $setup 'Te presento a Tamarindo'
  Save-Picture 'es-1-welcome'
  Push-Button $window 1
  $window = Wait-Text $setup 'Todo está listo.'
  if ([Win]::AllText($window).Contains('Se cerrará al instalar')) { throw 'It says that Tamarindo is open' }
  Save-Picture 'es-2-checks'
  Push-Button $window 1
  $window = Wait-Text $setup 'Abrir Tamarindo'
  Save-Picture 'es-3-finish'
  Push-Button $window 1
  for ($i = 0; -not (Test-Health); $i++) { if ($i -gt 60) { throw 'Tamarindo did not open' }; Start-Sleep 1 }
  Start-Sleep 4
  Save-Picture 'es-4-open'
  $setup.WaitForExit(20000) | Out-Null
  if ($setup.ExitCode -ne 0) { throw "The installer ended with $($setup.ExitCode)" }
  Write-Output 'ok: installs in Spanish and opens Tamarindo'

  # An update that cannot finish, with Tamarindo open, in English.
  $setup = Start-Installer $English
  Push-Button (Wait-Text $setup 'Meet Tamarindo') 1
  $window = Wait-Text $setup 'Tamarindo seems to be open'
  Save-Picture 'en-1-open'
  $locked = [IO.File]::Open("$folder\resources\app.asar", 'Open', 'Read', 'ReadWrite')
  Push-Button $window 1
  $end = (Get-Date).AddSeconds(90)
  $asked = $false
  $explained = $false
  while (-not $setup.HasExited -and (Get-Date) -lt $end) {
    foreach ($box in [Win]::Of($setup.Id)) {
      $text = [Win]::AllText($box)
      if ($text.Contains('Do you want to report the problem?')) {
        Save-Picture 'en-3-report'
        $asked = $true
        Push-Button $box 6 # Yes
      } elseif ($text.Contains('click Retry')) {
        Save-Picture 'en-2-problem'
        Push-Button $box 2 # Cancel
      } elseif ($text.Contains('it stays as it was')) {
        Save-Picture 'en-2-failed'
        $explained = $true
        Push-Button $box 2 # OK, which has this number when it is alone
      }
    }
    Start-Sleep -Milliseconds 500
  }
  $locked.Close()
  if (-not $explained) { Save-Picture 'failure'; throw 'It did not say that the old version stays' }
  if (-not $asked) { Save-Picture 'failure'; throw 'It did not offer to report the problem' }
  $address = $null
  for ($i = 0; -not $address -and $i -lt 20; $i++) {
    Start-Sleep 1
    $address = (Get-CimInstance Win32_Process).CommandLine | Select-String -Pattern 'https://github\.com/roman-vue/tamarindo/issues/new\S+' |
      ForEach-Object { $_.Matches[0].Value.Trim('"') } | Select-Object -First 1
  }
  Write-Output "The report: $address"
  if ($address -notmatch '\?template=install-problem\.yml&version=1\.1\.0-test&system=Windows%2010\.0\.\d+&step=[a-zA-Z%0-9]+$') { throw 'The report is not complete' }
  Get-Process msedge, chrome, firefox -ErrorAction SilentlyContinue | Stop-Process -Force
  Write-Output 'ok: explains a failed update and offers to report it'

  # The same update, without the problem.
  $setup = Start-Installer $English
  Push-Button (Wait-Text $setup 'Meet Tamarindo') 1
  $window = Wait-Text $setup 'Everything is ready.'
  # Somebody opens Tamarindo at the last moment.
  Start-Process "$folder\Tamarindo.exe"
  for ($i = 0; -not (Test-Health); $i++) { if ($i -gt 60) { throw 'The old Tamarindo did not open' }; Start-Sleep 1 }
  Push-Button $window 1
  $window = Wait-Text $setup 'Tamarindo seems to be open' 15
  Push-Button $window 1
  $window = Wait-Text $setup 'Open Tamarindo'
  Save-Picture 'en-4-finish'
  Push-Button $window 1
  for ($i = 0; -not (Test-Health); $i++) { if ($i -gt 60) { throw 'Tamarindo did not open' }; Start-Sleep 1 }
  Start-Sleep 4
  Save-Picture 'en-5-open'
  Write-Output 'ok: updates after the problem'
} finally {
  Get-Process Tamarindo, *setup* -ErrorAction SilentlyContinue | Stop-Process -Force
}
