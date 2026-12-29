# 아이좋아 메신저(ucware_m.exe)에서 "열어 본" 쪽지 본문을 모아 messages_YYYYMM.txt에 저장한다.
# Google Tasks 위젯이 실행할 때만 동작하며, 위젯이 꺼지면 함께 종료된다.
#   -OutDir    저장 폴더
#   -ParentPid 위젯 프로세스 ID (없어지면 스스로 종료)
# 쪽지 내용은 이 PC의 저장 폴더에만 기록하고 어디에도 전송하지 않는다.
param(
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$ParentPid = 0
)
$ErrorActionPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Add-Type @"
using System;using System.Text;using System.Runtime.InteropServices;using System.Collections.Generic;
public class MsgGrab{
 public delegate bool CB(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(CB c,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumChildWindows(IntPtr p,CB c,IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll",CharSet=CharSet.Auto)]static extern uint RegisterWindowMessage(string s);
 [DllImport("user32.dll")]static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr r);
 [DllImport("oleacc.dll")]static extern int ObjectFromLresult(IntPtr l,ref Guid g,IntPtr w,[MarshalAs(UnmanagedType.IDispatch)] out object o);
 static string Cls(IntPtr h){var s=new StringBuilder(256);GetClassName(h,s,256);return s.ToString();}
 public static string Title(IntPtr h){var s=new StringBuilder(512);GetWindowText(h,s,512);return s.ToString();}
 public static List<IntPtr[]> Views(uint pid){
  var res=new List<IntPtr[]>();
  EnumWindows((h,l)=>{uint p;GetWindowThreadProcessId(h,out p);
   if(p==pid&&IsWindowVisible(h)&&Cls(h).IndexOf("ucware_main")<0){
    var top=h;EnumChildWindows(h,(c,x)=>{if(Cls(c)=="Internet Explorer_Server"&&IsWindowVisible(c))res.Add(new IntPtr[]{top,c});return true;},IntPtr.Zero);}
   return true;},IntPtr.Zero);
  return res;}
 public static object Doc(IntPtr h){uint m=RegisterWindowMessage("WM_HTML_GETOBJECT");IntPtr r;
  SendMessageTimeout(h,m,IntPtr.Zero,IntPtr.Zero,2,2000,out r);if(r==IntPtr.Zero)return null;
  Guid g=new Guid("626FC520-A41E-11CF-A731-00A0C9082637");object o;ObjectFromLresult(r,ref g,IntPtr.Zero,out o);return o;}
}
"@

$seenFile = Join-Path $OutDir 'seen_hashes.txt'
$seen = New-Object 'System.Collections.Generic.HashSet[string]'
if (Test-Path $seenFile) { Get-Content $seenFile | ForEach-Object { [void]$seen.Add($_) } }
$sha = [Security.Cryptography.SHA1]::Create()

# --- helpers begin ---
# 같은 쪽지를 다시 열면 공백·빈 줄 수만 달라지기도 한다 → 공백을 뺀 본문으로도 "이미 모은 쪽지"인지 확인한다.
# (예전 기록의 원문 해시도 그대로 인정. 아래 시작할 때 messages_*.txt의 쪽지도 같은 방식으로 기록에 넣어 둔다)
function Get-NormHash([string]$t) {
  $n = $t -replace '\s+', ''
  'n-' + (([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($n)))) -replace '-', '').ToLower()
}
# --- helpers end ---

# 이미 모은 쪽지 본문의 공백 무시 해시를 기록에 넣는다 (이 기능이 생기기 전에 모은 쪽지도 막기 위해)
foreach ($mf in (Get-ChildItem -Path $OutDir -Filter 'messages_*.txt' -ErrorAction SilentlyContinue)) {
  $all = Get-Content -Path $mf.FullName -Raw -Encoding UTF8
  if (-not $all) { continue }
  foreach ($part in ([regex]::Split($all, '(?m)^={20} ') | Select-Object -Skip 1)) {
    $nl = $part.IndexOf("`n")
    if ($nl -lt 0) { continue }
    $b = $part.Substring($nl + 1)
    if (($b -replace '\s+', '').Length -ge 2) { [void]$seen.Add((Get-NormHash $b)) }
  }
}

while ($true) {
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  $proc = Get-Process ucware_m -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc) {
    foreach ($v in [MsgGrab]::Views([uint32]$proc.Id)) {
      try {
        # 받은 쪽지를 보는 창만 모은다: 통합메시지함, 쪽지 받기(중요쪽지 받기 포함).
        # 「쪽지 보내기」(작성창)는 내가 쓰는 글이라 모으지 않는다 — 쓰는 동안 내용이 계속 바뀌어 같은 글이 여러 번 저장되고 답장 원문도 딸려 왔음
        $winTitle = [MsgGrab]::Title($v[0])
        if (($winTitle -notlike '*통합메시지함*') -and ($winTitle -notlike '*쪽지 받기*')) { continue }
        $doc = [MsgGrab]::Doc($v[1])
        if (-not $doc) { continue }
        $text = $doc.body.innerText
        if (-not $text -or $text.Trim().Length -lt 2) { continue }
        $text = $text.Trim()
        $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)))
        $nhash = Get-NormHash $text
        # 원문이 같거나, 공백만 다른(다시 열어 본) 쪽지면 건너뜀
        if (-not $seen.Contains($hash) -and -not $seen.Contains($nhash)) {
          [void]$seen.Add($hash); [void]$seen.Add($nhash)
          Add-Content -Path $seenFile -Value $nhash
          $out = Join-Path $OutDir ('messages_' + (Get-Date -Format 'yyyyMM') + '.txt')
          $id = $nhash.Substring(2, 12)
          $entry = "==================== " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') +
                   " [" + [MsgGrab]::Title($v[0]) + "] id=" + $id + "`r`n" + $text + "`r`n`r`n"
          Add-Content -Path $out -Value $entry -Encoding UTF8
          Add-Content -Path $seenFile -Value $hash
        }
      } catch {}
    }
  }
  Start-Sleep -Seconds 2
}
