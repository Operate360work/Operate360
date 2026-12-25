@echo off

start "Backend" /D "%~dp0backend" cmd /k "python manage.py runserver"

start "Frontend" /D "%~dp0frontend" cmd /k "ng s --proxy-config proxy.conf.json"