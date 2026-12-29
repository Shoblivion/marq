@echo off
setlocal
rem Launches Marq in Chrome/Edge with --disable-print-preview so clicking "Print labels"
rem skips Chromium's built-in Print Preview (which fails on ZDesigner/thermal XPS capabilities)
rem and opens the Windows System Print Dialog directly (press Enter to print).

set "MARQ_HTML=%~dp0index.html"
set "MARQ_URL=file:///%MARQ_HTML:\=/%"
set "PROFILE_DIR=%LOCALAPPDATA%\Marq\BrowserPrintProfile"
set "BROWSER="

for %%P in (
  "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
) do (
  if not defined BROWSER if exist %%P set "BROWSER=%%~P"
)

if not defined BROWSER (
  echo Google Chrome atau Microsoft Edge tidak ditemukan.
  pause
  exit /b 1
)

if not exist "%PROFILE_DIR%" mkdir "%PROFILE_DIR%"
start "" "%BROWSER%" --disable-print-preview --user-data-dir="%PROFILE_DIR%" --app="%MARQ_URL%"
exit /b 0
