@echo off
REM ============================================================
REM start-server.bat
REM Kya karta hai: GameKnox folder ko local web server (port 8080) par chalata hai aur browser kholta hai.
REM Kaise kaam karta hai: "npx http-server" (Node.js chahiye) -c-1 = cache band, taaki naye assets turant dikhein.
REM Band karne ke liye: is window mein Ctrl+C dabao.
REM ============================================================
cd /d "%~dp0"
start "" http://localhost:8080
npx --yes http-server . -p 8080 -c-1
REM end of start-server.bat
