@echo off
REM Runs the whole site on this PC: http://localhost:5000  (admin password: admin)
setlocal
cd /d "%~dp0backend"

REM An old server still running on port 5000 would keep answering with OLD code. Offer to close it.
set BUSY=
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":5000 .*LISTENING"') do set BUSY=1
if defined BUSY (
  echo.
  echo A server is already running on port 5000 - probably an older run of this site.
  echo It would keep serving the OLD version of the code.
  choice /c SN /m "Close it and start fresh (S = yes, N = no)"
  if errorlevel 2 goto :fail
  for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":5000 .*LISTENING"') do taskkill /PID %%p /F >nul 2>&1
  timeout /t 2 /nobreak >nul
)

if not exist .venv (
  echo Creating Python environment...
  python -m venv .venv || goto :fail
)
.venv\Scripts\python -m pip install -q -r requirements.txt || goto :fail

REM Always rebuild the pages so what you see matches the code (about a second).
pushd ..\frontend
if not exist node_modules call npm install || goto :fail
call npm run build >nul || goto :fail
popd

if not defined ADMIN_PASSWORD set ADMIN_PASSWORD=admin
REM Demo data from the design mockups lives in the git-ignored local\ folder.
if exist "..\local\seed.py" .venv\Scripts\python ..\local\seed.py

echo.
echo Open http://localhost:5000   (click "Entrar", password: %ADMIN_PASSWORD%)
start "" http://localhost:5000
.venv\Scripts\python -m flask --app wsgi run --port 5000
goto :eof

:fail
echo Stopped. Check the messages above.
pause
