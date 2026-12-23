@echo off
rem Adds a Unity WebGL build to the site, or replaces the build of a project that is already there.
rem Drag the folder that Unity exported onto this file, or double-click it.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\add-project.ps1" %*
pause
