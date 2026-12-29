"""Local test-only settings; never point these tests at the production database."""
import os
os.environ.setdefault('DJANGO_SECRET_KEY', 'test-only-not-for-production')
os.environ.setdefault('DB_NAME', 'unused')
os.environ.setdefault('DB_USER', 'unused')
os.environ.setdefault('DB_PASSWORD', 'unused')
from .settings import *  # noqa: F403

DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}}
ALLOWED_HOSTS = ['testserver', 'localhost']
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False

# Physical business_data tables are PostgreSQL-only. SQLite tests exercise metadata/API
# permission logic; the record SQL must be tested with a disposable PostgreSQL database.
MIGRATION_MODULES = {"data_model_engine": None}
