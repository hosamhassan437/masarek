@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "NODE=%LOCALAPPDATA%\MasarakSync\node\node.exe"

if not exist "%NODE%" (
  echo.
  echo   Node مش متسطّب على الجهاز ده.
  echo   شغّل setup.bat مرة واحدة الأول، وبعدها شغّل الملف ده تاني.
  echo.
  pause
  exit /b 1
)

if not exist "%~dp0masarak-sync.json" (
  echo.
  echo   مفيش ملف masarak-sync.json جنب السكربت.
  echo   انسخ masarak-sync.example.json باسم masarak-sync.json وحط فيه serverUrl و token.
  echo.
  pause
  exit /b 1
)

"%NODE%" "%~dp0local-sync.js" %*
set "RC=%ERRORLEVEL%"
echo.
if "%RC%"=="0" (echo   خلصت بنجاح.) else (echo   فيه مشكلة، شوف الرسائل فوق واللوج.)
echo.
timeout /t 20 >nul
exit /b %RC%
