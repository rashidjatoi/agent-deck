# Stands in for a full-screen program: asks for the mouse, then reports a wheel movement.
Add-Type -Namespace Deck -Name Con -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n); [DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m); [DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);'
$h = [Deck.Con]::GetStdHandle(-10); $old = 0
[void][Deck.Con]::GetConsoleMode($h, [ref]$old)
[void][Deck.Con]::SetConsoleMode($h, 0x200)
$e = [char]27
[Console]::Write("$e[?1049h$e[?1000h$e[?1006hWHEEL-READY")
$in = [Console]::OpenStandardInput(); $buf = New-Object byte[] 256; $text = ''
while ($text -notmatch '\[<6[45];' -and $text -notmatch 'q') { $n = $in.Read($buf, 0, 256); if ($n -le 0) { break }; $text += [Text.Encoding]::ASCII.GetString($buf, 0, $n) }
[Console]::Write("$e[?1006l$e[?1000l$e[?1049l")
[void][Deck.Con]::SetConsoleMode($h, $old)
if ($text -match '\[<6[45];') { 'WHEEL-' + 'RECEIVED' } else { 'WHEEL-' + 'MISSING' }
