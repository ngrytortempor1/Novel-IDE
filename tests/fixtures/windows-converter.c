#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <wchar.h>
#include <string.h>

/* Fast deterministic LibreOffice substitute for device override/snapshot tests.
   The existing process-tree fixtures never pass --outdir. */
static int export_fixture(int argc, wchar_t **argv) {
    for (int index = 1; index + 1 < argc; index++) {
        if (wcscmp(argv[index], L"--outdir")) continue;
        wchar_t file[32768], exe[32768];
        int length = swprintf(file, 32768, L"%ls\\lo-input.pdf", argv[index + 1]);
        if (length < 0 || length >= 32768) return 21;
        DWORD size = GetModuleFileNameW(NULL, exe, 32768);
        if (!size || size >= 32768) return 22;
        const wchar_t *name = wcsrchr(exe, L'\\');
        name = name ? name + 1 : exe;
        const char *body = !wcscmp(name, L"first.exe") ? "%PDF-1.7 fixture first" :
                           !wcscmp(name, L"second.exe") ? "%PDF-1.7 fixture second" :
                           "%PDF-1.7 fixture fallback";
        HANDLE output = CreateFileW(file, GENERIC_WRITE, FILE_SHARE_READ,
                                    NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
        if (output == INVALID_HANDLE_VALUE) return 23;
        DWORD written = 0;
        DWORD bytes = (DWORD)strlen(body);
        BOOL success = WriteFile(output, body, bytes, &written, NULL);
        CloseHandle(output);
        return success && written == bytes ? 0 : 24;
    }
    return -1;
}

/* Deliberately uncooperative engine plus descendant, for Job Object tests. */
int wmain(int argc, wchar_t **argv) {
    int exported = export_fixture(argc, argv);
    if (exported >= 0) return exported;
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
