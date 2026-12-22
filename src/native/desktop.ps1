# 바탕화면·위젯 보기 도우미 (학교 위젯이 실행해 두고 표준 입력으로 명령을 보냄)
#   hide <건너뛸 PID> [이 PID만]  : 보이는 일반 창을 최소화하고 기억 → 최소화한 개수 출력
#   show                          : 기억한 창을 원래 순서대로 되살리고 보던 창을 앞으로 → 되살린 개수 출력
#   list <건너뛸 PID>             : (점검용) 최소화 대상 창의 클래스 이름만 출력
# 위젯 창은 건너뛸 PID(위젯 프로세스)로 빠지므로 그대로 남는다.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public static class DeskTgl{
 delegate bool EnumProc(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(EnumProc f,IntPtr l);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr h,uint c);
 [DllImport("user32.dll")]static extern int GetWindowTextLength(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern bool ShowWindow(IntPtr h,int c);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr h,int a,out int v,int s);
 static List<IntPtr> saved=new List<IntPtr>();static IntPtr fg=IntPtr.Zero;
 static readonly string[] skipCls={"Progman","WorkerW","Shell_TrayWnd","Shell_SecondaryTrayWnd","Windows.UI.Core.CoreWindow"};
 static string Cls(IntPtr h){var s=new StringBuilder(256);GetClassName(h,s,256);return s.ToString();}
 static List<IntPtr> Targets(uint skipPid,uint onlyPid){
  var r=new List<IntPtr>();
  EnumWindows((h,l)=>{
   if(!IsWindowVisible(h)||IsIconic(h))return true;
   uint pid;GetWindowThreadProcessId(h,out pid);
   if(pid==skipPid)return true;
   if(onlyPid!=0&&pid!=onlyPid)return true;
   int ex=GetWindowLong(h,-20);
   if((ex&0x80)!=0)return true;            // 도구 창(작은 떠 있는 창)
   if(GetWindow(h,4)!=IntPtr.Zero&&(ex&0x40000)==0)return true; // 다른 창에 딸린 창(대화상자 등)
   if(GetWindowTextLength(h)==0)return true;
   int cloaked;if(DwmGetWindowAttribute(h,14,out cloaked,4)==0&&cloaked!=0)return true; // 숨겨진 앱 창
   if(Array.IndexOf(skipCls,Cls(h))>=0)return true;
   r.Add(h);return true;},IntPtr.Zero);
  return r;}
 public static int Hide(uint skipPid,uint onlyPid){
  fg=GetForegroundWindow();saved=Targets(skipPid,onlyPid);
  foreach(var h in saved)ShowWindow(h,7); // SW_SHOWMINNOACTIVE: 포커스 이동 없이 최소화
  return saved.Count;}
 public static int Show(){
  int n=0;
  for(int i=saved.Count-1;i>=0;i--){var h=saved[i];if(IsIconic(h)){ShowWindow(h,4);n++;}} // 아래 창부터 SW_SHOWNOACTIVATE
  for(int i=saved.Count-1;i>=0;i--){var h=saved[i];if(IsIconic(h))ShowWindow(h,9);}       // 최대화했던 창 등은 SW_RESTORE
  if(fg!=IntPtr.Zero)SetForegroundWindow(fg);
  saved.Clear();return n;}
 public static string List(uint skipPid){var sb=new StringBuilder();foreach(var h in Targets(skipPid,0))sb.Append(Cls(h)).Append('|');return sb.ToString();}
}
"@
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $p = $line.Trim() -split '\s+'
  try {
    switch ($p[0]) {
      'hide' { [Console]::Out.WriteLine('hidden ' + [DeskTgl]::Hide([uint32]$p[1], [uint32]$(if ($p.Count -gt 2) { $p[2] } else { 0 }))) }
      'show' { [Console]::Out.WriteLine('shown ' + [DeskTgl]::Show()) }
      'list' { [Console]::Out.WriteLine('list ' + [DeskTgl]::List([uint32]$p[1])) }
      'exit' { exit }
    }
  } catch { [Console]::Out.WriteLine('error ' + $_.Exception.Message) }
}
