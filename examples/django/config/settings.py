import os

# Development example only
SECRET_KEY = os.environ.get("SECRET_KEY", "devset-local-example-only")
DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1"]
ROOT_URLCONF = __package__ + ".urls"
INSTALLED_APPS = []
