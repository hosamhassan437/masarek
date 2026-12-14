@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title تركيب مزامنة مسارك

echo.
echo   ===============================================
echo    مسارك - تركيب المزامنة اليومية على الجهاز
echo   ===============================================
echo.

set "URL="
set "TOKEN="
set /p URL=  اكتب رابط المنصة (مثال https://masarek.onrender.com):
if "%URL%"=="" goto :missing
set /p TOKEN=  الصق توكن المزامنة (SYNC_TOKEN):
if "%TOKEN%"=="" goto :missing

echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows.ps1" -ServerUrl "%URL%" -Token "%TOKEN%"
if errorlevel 1 (
  echo.
  echo   حصلت مشكلة أثناء التركيب. لو الرسالة بتتكلم عن صلاحيات، شغّل setup.bat بالزر اليمين واختار Run as administrator.
  echo.
  pause
  exit /b 1
)

echo.
echo   التركيب خلص بنجاح. المزامنة هتشتغل كل يوم 6 الصبح وأول ما تدخل الجهاز.
echo   للتشغيل اليدوي دلوقتي: MasarakSync.bat
echo.
pause
exit /b 0

:missing
echo.
echo   لازم تدخل الرابط والتوكن. شغّل setup.bat تاني.
echo.
pause
exit /b 1
