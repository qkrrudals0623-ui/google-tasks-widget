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

while ($true) {
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  $proc = Get-Process ucware_m -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc) {
    foreach ($v in [MsgGrab]::Views([uint32]$proc.Id)) {
      try {
        $doc = [MsgGrab]::Doc($v[1])
        if (-not $doc) { continue }
        $text = $doc.body.innerText
        if (-not $text -or $text.Trim().Length -lt 2) { continue }
        $text = $text.Trim()
        $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)))
        if ($seen.Add($hash)) {
          $out = Join-Path $OutDir ('messages_' + (Get-Date -Format 'yyyyMM') + '.txt')
          $id = ($hash -replace '-', '').Substring(0, 12).ToLower()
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
