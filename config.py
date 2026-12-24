import os
from pydantic import BaseModel

class Settings(BaseModel):
    database_url: str = os.getenv('DATABASE_URL', 'postgresql+psycopg://tajirly:tajirly@localhost:5432/tajirly')
    jwt_secret: str = os.getenv('JWT_SECRET', '')
    jwt_expire_minutes: int = int(os.getenv('JWT_EXPIRE_MINUTES', '10080'))
    cors_origins: list[str] = [x.strip() for x in os.getenv('CORS_ORIGINS', '*').split(',') if x.strip()]
    bootstrap_owner_email: str = os.getenv('BOOTSTRAP_OWNER_EMAIL', '').lower().strip()
    bootstrap_owner_password: str = os.getenv('BOOTSTRAP_OWNER_PASSWORD', '')

settings = Settings()
if not settings.jwt_secret:
    raise RuntimeError('JWT_SECRET must be set to a long random secret')
