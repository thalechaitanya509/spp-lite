#include "interp.hpp"

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif

#include <windows.h>
#include <commctrl.h>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>

namespace {

constexpr int IDC_BTN_RUN = 101;
constexpr int IDC_BTN_LOAD = 102;
constexpr int IDC_BTN_CLEAR = 103;
constexpr int IDC_LBL_STATUS = 104;
constexpr int IDC_EDIT_CODE = 105;
constexpr int IDC_EDIT_OUT = 106;
constexpr int IDC_TREE_AST = 107;
constexpr int IDC_LBL_CODE = 108;
constexpr int IDC_LBL_OUT = 109;
constexpr int IDC_LBL_AST = 110;

struct AppState {
    HWND hwndMain = nullptr;
    HWND btnRun = nullptr;
    HWND btnLoad = nullptr;
    HWND btnClear = nullptr;
    HWND lblStatus = nullptr;
    HWND lblCode = nullptr;
    HWND lblOut = nullptr;
    HWND lblAst = nullptr;
    HWND editCode = nullptr;
    HWND editOut = nullptr;
    HWND treeAst = nullptr;
    HFONT uiFont = nullptr;
    HFONT monoFont = nullptr;
};

std::wstring toWide(const std::string& utf8) {
    if (utf8.empty()) return {};
    int needed = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
    if (needed <= 0) return {};
    std::wstring wide(static_cast<size_t>(needed), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), &wide[0], needed);
    return wide;
}

std::string toUtf8(const std::wstring& wide) {
    if (wide.empty()) return {};
    int needed = WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), nullptr, 0, nullptr, nullptr);
    if (needed <= 0) return {};
    std::string utf8(static_cast<size_t>(needed), '\0');
    WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), &utf8[0], needed, nullptr, nullptr);
    return utf8;
}

std::string normalizeCrLf(const std::string& text) {
    std::string out;
    out.reserve(text.size() + 16);
    for (size_t i = 0; i < text.size(); ++i) {
        if (text[i] == '\r') continue;
        if (text[i] == '\n') out += "\r\n";
        else out += text[i];
    }
    return out;
}

std::string stripCr(const std::string& text) {
    std::string out;
    out.reserve(text.size());
    for (char c : text) {
        if (c != '\r') out += c;
    }
    return out;
}

std::string getWindowTextUtf8(HWND hwnd) {
    int len = GetWindowTextLengthW(hwnd);
    if (len <= 0) return {};
    std::wstring buf(static_cast<size_t>(len) + 1, L'\0');
    int copied = GetWindowTextW(hwnd, &buf[0], len + 1);
    buf.resize(static_cast<size_t>(copied));
    return toUtf8(buf);
}

void setWindowTextUtf8(HWND hwnd, const std::string& utf8) {
    std::wstring wide = toWide(utf8);
    SetWindowTextW(hwnd, wide.c_str());
}

std::string loadDemoOrDefault() {
    std::ifstream file("demo.spl");
    if (file) {
        std::stringstream ss;
        ss << file.rdbuf();
        return ss.str();
    }
    return "inscribe x = 5;\nproclaim x;\n";
}

std::string formatNodeLabel(const Node& node) {
    std::string label = node.kind;
    if (!node.text.empty()) {
        label += ": " + node.text;
    }
    label += "  (line " + std::to_string(node.line) + ")";
    return label;
}

HTREEITEM insertAstNode(HWND tree, HTREEITEM parent, const Node& node) {
    std::wstring label = toWide(formatNodeLabel(node));
    TVINSERTSTRUCTW tvis{};
    tvis.hParent = parent;
    tvis.hInsertAfter = TVI_LAST;
    tvis.item.mask = TVIF_TEXT;
    tvis.item.pszText = &label[0];
    HTREEITEM item = TreeView_InsertItem(tree, &tvis);
    for (const auto& child : node.kids) {
        insertAstNode(tree, item, *child);
    }
    if (!node.kids.empty()) {
        TreeView_Expand(tree, item, TVE_EXPAND);
    }
    return item;
}

void populateAstTree(HWND tree, const Node& root) {
    SendMessageW(tree, WM_SETREDRAW, FALSE, 0);
    TreeView_DeleteAllItems(tree);
    insertAstNode(tree, TVI_ROOT, root);
    SendMessageW(tree, WM_SETREDRAW, TRUE, 0);
    InvalidateRect(tree, nullptr, TRUE);
}

void runProgram(AppState& state) {
    std::string src = stripCr(getWindowTextUtf8(state.editCode));
    NodePtr ast;

    try {
        auto tokens = tokenize(src);
        ast = parse(tokens);
    } catch (const std::exception& e) {
        TreeView_DeleteAllItems(state.treeAst);
        setWindowTextUtf8(state.editOut, normalizeCrLf(std::string("Syntax/Lex Error:\n") + e.what()));
        setWindowTextUtf8(state.lblStatus, "Status: Syntax/Lex Error");
        return;
    }

    populateAstTree(state.treeAst, *ast);

    try {
        std::string output = run(*ast);
        if (output.empty()) {
            output = "(no output)";
        }
        setWindowTextUtf8(state.editOut, normalizeCrLf(output));
        setWindowTextUtf8(state.lblStatus, "Status: Success");
    } catch (const std::exception& e) {
        setWindowTextUtf8(state.editOut, normalizeCrLf(std::string("Runtime Error:\n") + e.what()));
        setWindowTextUtf8(state.lblStatus, "Status: Runtime Error");
    }
}

void loadDemoIntoEditor(AppState& state) {
    setWindowTextUtf8(state.editCode, normalizeCrLf(loadDemoOrDefault()));
    setWindowTextUtf8(state.lblStatus, "Status: Loaded demo.spl");
}

void clearResults(AppState& state) {
    setWindowTextUtf8(state.editOut, "");
    TreeView_DeleteAllItems(state.treeAst);
    setWindowTextUtf8(state.lblStatus, "Status: Cleared");
}

LRESULT CALLBACK codeEditorSubclassProc(
    HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR /*uIdSubclass*/, DWORD_PTR /*dwRefData*/) {
    if (msg == WM_KEYDOWN) {
        if (wParam == 'A' && (GetKeyState(VK_CONTROL) & 0x8000)) {
            SendMessageW(hwnd, EM_SETSEL, 0, -1);
            return 0;
        }
    } else if (msg == WM_CHAR && wParam == 1) {
        // Suppress beep emitted by multiline EDIT on Ctrl+A.
        return 0;
    } else if (msg == WM_NCDESTROY) {
        RemoveWindowSubclass(hwnd, codeEditorSubclassProc, 1);
    }
    return DefSubclassProc(hwnd, msg, wParam, lParam);
}

void layoutControls(HWND hwnd, AppState& state) {
    RECT rc{};
    GetClientRect(hwnd, &rc);
    const int width = rc.right - rc.left;
    const int height = rc.bottom - rc.top;

    const int pad = 10;
    const int gap = 8;
    const int topBarH = 30;
    const int labelH = 20;

    int x = pad;
    int y = pad;
    MoveWindow(state.btnRun, x, y, 100, topBarH, TRUE);
    x += 100 + gap;
    MoveWindow(state.btnLoad, x, y, 120, topBarH, TRUE);
    x += 120 + gap;
    MoveWindow(state.btnClear, x, y, 80, topBarH, TRUE);
    x += 80 + 16;
    MoveWindow(state.lblStatus, x, y + 6, (width - pad) - x, 20, TRUE);

    const int contentTop = pad + topBarH + pad;
    const int contentH = height - contentTop - pad;
    if (contentH <= labelH) return;

    const int leftW = (width - 2 * pad - gap) / 2;
    const int rightX = pad + leftW + gap;
    const int rightW = width - pad - rightX;

    MoveWindow(state.lblCode, pad, contentTop, leftW, labelH, TRUE);
    MoveWindow(state.editCode, pad, contentTop + labelH + 2, leftW, contentH - labelH - 2, TRUE);

    const int outH = (contentH - gap) * 42 / 100;
    const int astTop = contentTop + outH + gap;
    const int astH = contentH - outH - gap;

    MoveWindow(state.lblOut, rightX, contentTop, rightW, labelH, TRUE);
    MoveWindow(state.editOut, rightX, contentTop + labelH + 2, rightW, outH - labelH - 2, TRUE);

    MoveWindow(state.lblAst, rightX, astTop, rightW, labelH, TRUE);
    MoveWindow(state.treeAst, rightX, astTop + labelH + 2, rightW, astH - labelH - 2, TRUE);
}

void createChildControls(HWND hwnd, AppState& state) {
    HINSTANCE inst = GetModuleHandleW(nullptr);

    state.uiFont = CreateFontW(
        -15, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
        DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI");
    state.monoFont = CreateFontW(
        -15, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
        FIXED_PITCH | FF_MODERN, L"Consolas");

    auto makeCtrl = [&](const wchar_t* cls, const wchar_t* text, DWORD style, DWORD exStyle, int id, HFONT font) {
        HWND h = CreateWindowExW(
            exStyle, cls, text, WS_CHILD | WS_VISIBLE | style,
            0, 0, 0, 0, hwnd, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), inst, nullptr);
        SendMessageW(h, WM_SETFONT, reinterpret_cast<WPARAM>(font), TRUE);
        return h;
    };

    state.btnRun = makeCtrl(L"BUTTON", L"Run (F5)", BS_DEFPUSHBUTTON | WS_TABSTOP, 0, IDC_BTN_RUN, state.uiFont);
    state.btnLoad = makeCtrl(L"BUTTON", L"Load demo.spl", BS_PUSHBUTTON | WS_TABSTOP, 0, IDC_BTN_LOAD, state.uiFont);
    state.btnClear = makeCtrl(L"BUTTON", L"Clear", BS_PUSHBUTTON | WS_TABSTOP, 0, IDC_BTN_CLEAR, state.uiFont);
    state.lblStatus = makeCtrl(L"STATIC", L"Status: Ready", SS_LEFT | SS_NOPREFIX, 0, IDC_LBL_STATUS, state.uiFont);

    state.lblCode = makeCtrl(L"STATIC", L"S++ Lite Code", SS_LEFT, 0, IDC_LBL_CODE, state.uiFont);
    state.editCode = makeCtrl(
        L"EDIT", L"",
        WS_TABSTOP | WS_VSCROLL | WS_HSCROLL | ES_MULTILINE | ES_AUTOVSCROLL | ES_AUTOHSCROLL | ES_WANTRETURN,
        WS_EX_CLIENTEDGE, IDC_EDIT_CODE, state.monoFont);
    SendMessageW(state.editCode, EM_SETLIMITTEXT, 0, 0);
    SetWindowSubclass(state.editCode, codeEditorSubclassProc, 1, reinterpret_cast<DWORD_PTR>(&state));

    state.lblOut = makeCtrl(L"STATIC", L"Output", SS_LEFT, 0, IDC_LBL_OUT, state.uiFont);
    state.editOut = makeCtrl(
        L"EDIT", L"",
        WS_TABSTOP | WS_VSCROLL | WS_HSCROLL | ES_MULTILINE | ES_AUTOVSCROLL | ES_AUTOHSCROLL | ES_READONLY,
        WS_EX_CLIENTEDGE, IDC_EDIT_OUT, state.monoFont);

    state.lblAst = makeCtrl(L"STATIC", L"AST Tree View", SS_LEFT, 0, IDC_LBL_AST, state.uiFont);
    state.treeAst = makeCtrl(
        WC_TREEVIEWW, L"",
        WS_TABSTOP | TVS_HASBUTTONS | TVS_HASLINES | TVS_LINESATROOT | TVS_SHOWSELALWAYS,
        WS_EX_CLIENTEDGE, IDC_TREE_AST, state.uiFont);

    loadDemoIntoEditor(state);
    runProgram(state);
}

LRESULT CALLBACK mainWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* state = reinterpret_cast<AppState*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));

    switch (msg) {
        case WM_CREATE: {
            auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
            state = reinterpret_cast<AppState*>(cs->lpCreateParams);
            state->hwndMain = hwnd;
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(state));
            createChildControls(hwnd, *state);
            layoutControls(hwnd, *state);
            return 0;
        }
        case WM_SIZE:
            if (state) layoutControls(hwnd, *state);
            return 0;
        case WM_GETMINMAXINFO: {
            auto* mmi = reinterpret_cast<MINMAXINFO*>(lParam);
            mmi->ptMinTrackSize.x = 680;
            mmi->ptMinTrackSize.y = 460;
            return 0;
        }
        case WM_COMMAND:
            if (!state) break;
            switch (LOWORD(wParam)) {
                case IDC_BTN_RUN:
                    runProgram(*state);
                    return 0;
                case IDC_BTN_LOAD:
                    loadDemoIntoEditor(*state);
                    return 0;
                case IDC_BTN_CLEAR:
                    clearResults(*state);
                    return 0;
            }
            break;
        case WM_KEYDOWN:
            if (wParam == VK_F5 && state) {
                runProgram(*state);
                return 0;
            }
            break;
        case WM_DESTROY:
            if (state) {
                if (state->uiFont) DeleteObject(state->uiFont);
                if (state->monoFont) DeleteObject(state->monoFont);
            }
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

}  // namespace

int WINAPI WinMain(HINSTANCE hInstance, HINSTANCE, LPSTR, int nCmdShow) {
    INITCOMMONCONTROLSEX icex{};
    icex.dwSize = sizeof(icex);
    icex.dwICC = ICC_TREEVIEW_CLASSES;
    InitCommonControlsEx(&icex);

    const wchar_t* className = L"SppLiteGuiWindow";
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = mainWndProc;
    wc.hInstance = hInstance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_BTNFACE + 1);
    wc.lpszClassName = className;
    if (!RegisterClassExW(&wc)) return 1;

    AppState state;
    HWND hwnd = CreateWindowExW(
        0, className, L"S++ Lite IDE",
        WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        CW_USEDEFAULT, CW_USEDEFAULT, 1020, 680,
        nullptr, nullptr, hInstance, &state);
    if (!hwnd) return 1;

    ShowWindow(hwnd, nCmdShow);
    UpdateWindow(hwnd);

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_KEYDOWN && msg.wParam == VK_F5) {
            runProgram(state);
            continue;
        }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return static_cast<int>(msg.wParam);
}
