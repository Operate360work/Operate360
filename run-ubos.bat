@echo off

start "Backend" /D "%~dp0backend" cmd /k "call venv\Scripts\activate.bat && python manage.py runserver"

start "Frontend" /D "%~dp0frontend" cmd /k "ng s --proxy-config proxy.conf.json"