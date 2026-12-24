from datetime import datetime, timedelta, timezone
import uuid, jwt
from passlib.context import CryptContext
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from .config import settings
from .db import get_db
from .models import User

pwd = CryptContext(schemes=['bcrypt'], deprecated='auto')
bearer = HTTPBearer(auto_error=False)
def hash_password(password: str): return pwd.hash(password)
def verify_password(password: str, hashed: str): return pwd.verify(password, hashed)
def issue_token(user: User):
    now = datetime.now(timezone.utc)
    return jwt.encode({'sub': user.id, 'iat': now, 'exp': now + timedelta(minutes=settings.jwt_expire_minutes)}, settings.jwt_secret, algorithm='HS256')
def current_user(creds: HTTPAuthorizationCredentials = Depends(bearer), db: Session = Depends(get_db)):
    if not creds: raise HTTPException(401, 'يلزم تسجيل الدخول')
    try: uid = jwt.decode(creds.credentials, settings.jwt_secret, algorithms=['HS256'])['sub']
    except Exception: raise HTTPException(401, 'جلسة الدخول غير صالحة أو منتهية')
    user = db.get(User, uid)
    if not user or not user.active: raise HTTPException(401, 'الحساب غير نشط')
    return user
def new_id(): return str(uuid.uuid4())
