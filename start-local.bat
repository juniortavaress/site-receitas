@echo off
REM Runs the whole site on this PC: http://localhost:5000  (admin password: admin)
setlocal
cd /d "%~dp0backend"

if not exist .venv (
  echo Creating Python environment...
  python -m venv .venv || goto :fail
)
.venv\Scripts\python -m pip install -q -r requirements.txt || goto :fail

if not exist "..\frontend\dist\index.html" (
  echo Building the frontend...
  pushd ..\frontend
  call npm install && call npm run build || goto :fail
  popd
)

if not defined ADMIN_PASSWORD set ADMIN_PASSWORD=admin
REM Demo data from the design mockups lives in the git-ignored local\ folder.
if exist "..\local\seed.py" .venv\Scripts\python ..\local\seed.py

echo.
echo Open http://localhost:5000   (login at /entrar, password: %ADMIN_PASSWORD%)
start "" http://localhost:5000
.venv\Scripts\python -m flask --app wsgi run --port 5000
goto :eof

:fail
echo Something failed. Check the messages above.
pause
