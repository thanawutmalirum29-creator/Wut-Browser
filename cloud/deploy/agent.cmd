@echo off
setlocal
set "WUT_AGENT_ROOT=%~dp0"
set "WUT_AGENT_FILE=%LOCALAPPDATA%\Wut\agent.json"
"%ProgramFiles%\nodejs\node.exe" "%~dp0start-agent.mjs"
