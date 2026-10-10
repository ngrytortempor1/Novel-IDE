#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <wchar.h>
#include <string.h>

/* Deliberately uncooperative engine plus descendant, for Job Object tests. */
int wmain(int argc, wchar_t **argv) {
    wchar_t marker[32768];
    if (!GetEnvironmentVariableW(L"NOVEL_TEST_HEARTBEAT", marker, 32768)) return 2;
    wchar_t flood[2];
    if (!(argc > 1 && !wcscmp(argv[1], L"--child")) && GetEnvironmentVariableW(L"NOVEL_TEST_FLOOD", flood, 2)) {
        char bytes[65536]; memset(bytes, 'x', sizeof(bytes));
        DWORD written;
        for (;;) if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), bytes, sizeof(bytes), &written, NULL)) return 0;
    }
    if (argc > 1 && !wcscmp(argv[1], L"--child")) {
        for (;;) {
            HANDLE file = CreateFileW(marker, GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                                      NULL, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
            if (file == INVALID_HANDLE_VALUE) return 3;
            DWORD written;
            SetFilePointer(file, 0, NULL, FILE_END);
            WriteFile(file, ".", 1, &written, NULL);
            CloseHandle(file);
            Sleep(40);
        }
    }
    wchar_t exe[32768], command[32790];
    GetModuleFileNameW(NULL, exe, 32768);
    swprintf(command, 32790, L"\"%ls\" --child", exe);
    STARTUPINFOW startup = {0}; startup.cb = sizeof(startup);
    PROCESS_INFORMATION process = {0};
    if (!CreateProcessW(exe, command, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &startup, &process)) return 4;
    CloseHandle(process.hThread); CloseHandle(process.hProcess);
    for (;;) Sleep(1000);
}
