#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <stdio.h>
#include <wchar.h>
#include <shellapi.h>
static HWND dialog, notepad;
static void output(HWND h) {
  wchar_t cls[128], text[65536]; char utf8[262144];
  GetClassNameW(h,cls,128); text[0]=0;
  SendMessageTimeoutW(h,WM_GETTEXT,65536,(LPARAM)text,SMTO_ABORTIFHUNG,1000,NULL);
  WideCharToMultiByte(CP_UTF8,0,text,-1,utf8,sizeof utf8,NULL,NULL);
  DWORD_PTR checked=0;
  SendMessageTimeoutW(h,BM_GETCHECK,0,0,SMTO_ABORTIFHUNG,1000,&checked);
  printf("%d\t%d\t%ld\t",GetDlgCtrlID(h),IsWindowEnabled(h),(long)checked);
  char c[512]; WideCharToMultiByte(CP_UTF8,0,cls,-1,c,sizeof c,NULL,NULL);
  printf("%s\t%s\n",c,utf8);
}
static BOOL CALLBACK children(HWND h, LPARAM ignored) {
  if (IsWindowVisible(h)) output(h);
  return TRUE;
}
static BOOL CALLBACK windows(HWND h, LPARAM ignored) {
  wchar_t cls[128], text[512];
  if (!IsWindowVisible(h)) return TRUE;
  GetClassNameW(h,cls,128); GetWindowTextW(h,text,512);
  if (!wcscmp(cls,L"#32770") && wcsstr(text,L"Novel IDE")) dialog=h;
  /* Do not read or close another document open in the test account. */
  if (!wcscmp(cls,L"Notepad") && wcsstr(text,L"README-ja")) notepad=h;
  return TRUE;
}
static BOOL CALLBACK readtext(HWND h, LPARAM ignored) {
  wchar_t cls[128]; GetClassNameW(h,cls,128);
  if (!wcscmp(cls,L"Edit")) output(h);
  return TRUE;
}
int wmain(int argc,wchar_t **argv) {
  EnumWindows(windows,0);
  if(argc<2) return 2;
  if(!wcscmp(argv[1],L"list")) {
    if(!dialog) return 3;
    output(dialog); EnumChildWindows(dialog,children,0); return 0;
  }
  if(!wcscmp(argv[1],L"next")) {
    if(!dialog || !IsWindowEnabled(GetDlgItem(dialog,1))) return 3;
    PostMessageW(GetDlgItem(dialog,1),BM_CLICK,0,0); return 0;
  }
  if(!wcscmp(argv[1],L"readme")) {
    if(!notepad) return 3;
    output(notepad); EnumChildWindows(notepad,readtext,0); return 0;
  }
  if(!wcscmp(argv[1],L"close-readme")) {
    if(!notepad) return 3;
    PostMessageW(notepad,WM_CLOSE,0,0); return 0;
  }
  if(!wcscmp(argv[1],L"open") && argc==3) {
    return (INT_PTR)ShellExecuteW(NULL,L"open",argv[2],NULL,NULL,SW_SHOW)>32?0:4;
  }
  return 2;
}
