"""Vercel entrypoint. Vercel needs a module-level ASGI `app`; locally uvicorn calls the create_app factory.

Settings come from the Vercel project's environment variables (see README, "Deploy on Vercel").
"""

from app.main import create_app

app = create_app()
