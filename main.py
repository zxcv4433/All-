from datetime import datetime, timezone
from typing import Any
import uuid, os
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from fastapi.responses import FileResponse
import httpx
from .config import settings
from .db import Base, engine, get_db, SessionLocal
from .models import User, Record, StoredFile
from .security import current_user, hash_password, verify_password, issue_token, new_id

Base.metadata.create_all(bind=engine)
app = FastAPI(title='Tajirly API', version='1.0.0')
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins if '*' not in settings.cors_origins else ['*'], allow_credentials=False, allow_methods=['*'], allow_headers=['*'])

class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    displayName: str = ''
class DataRequest(BaseModel):
    action: str
    collection: str
    id: str | None = None
    data: dict[str, Any] | None = None
    rows: list[dict[str, Any]] | None = None
    filters: dict[str, Any] = {}
    limit: int = 100
    offset: int = 0
    order: Any = None
    idField: str | None = None
    expiresAt: str | None = None
    query: str | None = None
    fields: list[str] | None = None
    field: str | None = None
    groupField: Any = None
    agg: str | None = None
    after: dict[str, Any] | None = None
    by: float | None = None
    ids: list[str] | None = None

def record_out(r: Record):
    return {'id': r.record_id, 'createdAt': r.created_at.isoformat(), 'updatedAt': r.updated_at.isoformat(), **(r.payload or {})}

@app.get('/health')
def health(db: Session = Depends(get_db)):
    try: db.execute(select(1))
    except Exception: raise HTTPException(503,'قاعدة البيانات غير متاحة')
    return {'status':'ok','service':'tajirly-api','database':'connected'}

@app.post('/api/auth/register')
def register(body: Credentials, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)): raise HTTPException(409, 'البريد الإلكتروني مسجل مسبقاً')
    role = 'owner' if settings.bootstrap_owner_email and email == settings.bootstrap_owner_email else 'merchant'
    user = User(id=new_id(), email=email, display_name=body.displayName.strip() or email.split('@')[0], password_hash=hash_password(body.password), role=role)
    db.add(user); db.commit(); db.refresh(user)
    return {'token':issue_token(user),'user':{'id':user.id,'email':user.email,'displayName':user.display_name,'role':user.role}}

@app.post('/api/auth/login')
def login(body: Credentials, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash): raise HTTPException(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة')
    if not user.active: raise HTTPException(403, 'الحساب موقوف')
    return {'token':issue_token(user),'user':{'id':user.id,'email':user.email,'displayName':user.display_name,'role':user.role}}

@app.get('/api/auth/me')
def me(user: User = Depends(current_user)):
    return {'id':user.id,'email':user.email,'displayName':user.display_name,'role':user.role}

def _field(row, path):
    value = row
    for part in str(path or '').split('.'):
        value = value.get(part) if isinstance(value, dict) else None
    return value

def _matches(row, filters):
    for key, expected in (filters or {}).items():
        actual = _field(row, key)
        if isinstance(expected, dict):
            for op, val in expected.items():
                try:
                    if op == 'gte' and not (actual is not None and actual >= val): return False
                    if op == 'gt' and not (actual is not None and actual > val): return False
                    if op == 'lte' and not (actual is not None and actual <= val): return False
                    if op == 'lt' and not (actual is not None and actual < val): return False
                    if op == 'ne' and actual == val: return False
                    if op == 'in' and actual not in val: return False
                    if op == 'between' and not (actual is not None and val[0] <= actual <= val[1]): return False
                except (TypeError, ValueError, IndexError): return False
        elif actual != expected: return False
    return True

@app.post('/api/app/{project_id}/data')
def data_api(project_id: str, body: DataRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    action, collection = body.action, body.collection
    if not collection or len(collection) > 100: raise HTTPException(400, 'اسم المجموعة غير صالح')
    q = select(Record).where(Record.owner_id == user.id, Record.collection == collection)
    def all_rows(): return [record_out(r) for r in db.scalars(q)]
    if action in ('select','selectShared','selectAll','selectAllShared','search','searchShared','groupBy','groupByShared','count','countShared','sum','sumShared','avg','avgShared'):
        rows = [x for x in all_rows() if _matches(x, body.filters)]
        if action.startswith('search'):
            term = str(getattr(body, 'query', '') or '').casefold()
            fields = getattr(body, 'fields', None)
            rows = [r for r in rows if term and any(term in str(_field(r, f) if fields else r).casefold() for f in (fields or ['']))]
        if action.startswith('count'): return {'count':len(rows)}
        if action.startswith(('sum','avg')):
            vals = [_field(r, getattr(body,'field',None)) for r in rows]
            nums = [float(v) for v in vals if isinstance(v,(int,float)) and not isinstance(v,bool)]
            return {'value': (sum(nums) if action.startswith('sum') else (sum(nums)/len(nums) if nums else 0))}
        if action.startswith('groupBy'):
            gf = body.groupField
            def group_key(r):
                if isinstance(gf, list): return tuple(_field(r, x) if isinstance(x,str) else None for x in gf)
                if isinstance(gf, dict):
                    typ, fld = next(iter(gf.items())); raw = str(_field(r,fld) or '')
                    return raw[:10] if typ == 'day' else raw[:7] if typ == 'month' else raw[:10]
                return _field(r,gf)
            buckets={}
            for r in rows: buckets.setdefault(group_key(r),[]).append(r)
            out=[]
            for key, items in buckets.items():
                item={'key':list(key) if isinstance(key,tuple) else key,'count':len(items)}
                agg=getattr(body,'agg',None); fld=getattr(body,'field',None)
                if agg and fld:
                    vals=[_field(x,fld) for x in items]; nums=[v for v in vals if isinstance(v,(int,float))]
                    if agg=='sum': item['value']=sum(nums)
                    elif agg=='avg': item['value']=sum(nums)/len(nums) if nums else 0
                    elif agg=='min': item['value']=min(vals) if vals else None
                    elif agg=='max': item['value']=max(vals) if vals else None
                out.append(item)
            order=getattr(body,'order',None) or '-count'
            sortkey='value' if 'value' in order else 'key' if 'key' in order else 'count'
            out.sort(key=lambda x: (x.get(sortkey) is None, str(x.get(sortkey)) if isinstance(x.get(sortkey),str) else x.get(sortkey) or 0), reverse=order.startswith('-'))
            off=max(getattr(body,'offset',0),0); lim=min(max(getattr(body,'limit',100),1),20000)
            return out[off:off+lim]
        order = getattr(body,'order',None)
        if isinstance(order,str) and order:
            desc=order.startswith('-'); key=order[1:] if desc else order
            rows.sort(key=lambda r: (_field(r,key) is None, _field(r,key) or ''), reverse=desc)
        else: rows.sort(key=lambda r:r.get('createdAt',''), reverse=True)
        after=getattr(body,'after',None)
        if after: rows=[r for r in rows if (r.get('createdAt',''),r.get('id','')) > (after.get('createdAt',''),after.get('id',''))]
        offset=max(getattr(body,'offset',0),0); limit=min(max(getattr(body,'limit',100),1),1000)
        page=rows[offset:offset+limit]
        if action.startswith('selectAll'):
            nxt={'createdAt':page[-1].get('createdAt'), 'id':page[-1].get('id')} if len(page)==limit else None
            return {'rows':page,'nextCursor':nxt}
        return page
    if action in ('get','getShared'):
        row=db.scalar(q.where(Record.record_id==body.id)); return record_out(row) if row else None
    if action in ('insert','insertShared','upsert','upsertShared'):
        rid=body.id or str(uuid.uuid4()); existing=db.scalar(q.where(Record.record_id==rid))
        if existing and action.startswith('insert'): raise HTTPException(409,'المعرف موجود مسبقاً')
        if existing:
            existing.payload={**(existing.payload or {}),**(body.data or {})}; existing.updated_at=datetime.now(timezone.utc); db.commit(); db.refresh(existing); return record_out(existing)
        row=Record(collection=collection,owner_id=user.id,record_id=rid,payload=body.data or {})
        db.add(row); db.commit(); db.refresh(row); return record_out(row)
    if action in ('insertMany','insertManyShared'):
        out=[]
        for item in (body.rows or [])[:500]:
            rid=str(item.get(body.idField)) if body.idField and item.get(body.idField) is not None else str(uuid.uuid4())
            existing=db.scalar(q.where(Record.record_id==rid))
            if existing: existing.payload=item; existing.updated_at=datetime.now(timezone.utc)
            else: db.add(Record(collection=collection,owner_id=user.id,record_id=rid,payload=item))
            out.append({'id':rid,**item})
        db.commit(); return out
    if action in ('update','updateShared'):
        row=db.scalar(q.where(Record.record_id==body.id))
        if not row: raise HTTPException(404,'السجل غير موجود')
        row.payload={**(row.payload or {}),**(body.data or {})}; row.updated_at=datetime.now(timezone.utc); db.commit(); db.refresh(row); return record_out(row)
    if action in ('delete','deleteShared'):
        row=db.scalar(q.where(Record.record_id==body.id))
        if not row: return {'deleted':False}
        db.delete(row); db.commit(); return {'deleted':True}
    if action in ('increment','incrementShared'):
        row=db.scalar(q.where(Record.record_id==body.id))
        if not row: return None
        payload=dict(row.payload or {}); field=body.field; old=_field(payload,field) or 0
        if '.' in field:
            cur=payload; parts=field.split('.')
            for part in parts[:-1]: cur=cur.setdefault(part,{})
            cur[parts[-1]]=old+(getattr(body,'by',1) or 1)
        else: payload[field]=old+(getattr(body,'by',1) or 1)
        row.payload=payload; row.updated_at=datetime.now(timezone.utc); db.commit(); db.refresh(row); return record_out(row)
    if action in ('history',):
        row=db.scalar(q.where(Record.record_id==body.id)); return [record_out(row)] if row else []
    if action in ('setSecret','checkSecret','readSecret','clearSecret'):
        raise HTTPException(501,'عمليات الأسرار تحتاج وحدة تخزين مشفرة مستقلة ولم تُفعّل بعد')
    if action in ('batch',):
        raise HTTPException(501,'عمليات batch لم تُفعّل بعد')
    if action in ('migrateSharedToGroup',):
        return {'results':[{'id':rid,'ok':False,'reason':'المشاركة بين الحسابات غير مدعومة في وضع عزل التجار'} for rid in (getattr(body,'ids',[]) or [])]}
    raise HTTPException(400,f'العملية غير مدعومة: {action}')

class AIRequest(BaseModel):
    prompt: str = ''
    system: str | None = None
    messages: list[dict[str, str]] | None = None
    json: bool = False
    quality: str | None = None
    stream: bool = False

@app.post('/api/app/{project_id}/ai')
async def ai_generate(project_id: str, body: AIRequest, user: User = Depends(current_user)):
    api_key=os.getenv('GEMINI_API_KEY','').strip()
    if not api_key: raise HTTPException(503,'خدمة الذكاء الاصطناعي غير مهيأة: أضف GEMINI_API_KEY إلى متغيرات الخادم')
    model=os.getenv('GEMINI_MODEL','gemini-2.5-flash')
    contents=[]
    if body.messages:
        for msg in body.messages:
            role='model' if msg.get('role')=='assistant' else 'user'
            contents.append({'role':role,'parts':[{'text':str(msg.get('content',''))}]})
    else: contents=[{'role':'user','parts':[{'text':body.prompt}]}]
    payload={'contents':contents,'generationConfig':{'temperature':0.4}}
    if body.system: payload['systemInstruction']={'parts':[{'text':body.system}]}
    if body.json: payload['generationConfig']['responseMimeType']='application/json'
    url=f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}'
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(300.0,connect=20.0)) as client:
            response=await client.post(url,json=payload)
        if response.status_code>=400:
            detail='فشل مزود Gemini'
            try: detail=response.json().get('error',{}).get('message',detail)
            except Exception: pass
            raise HTTPException(502,detail)
        result=response.json()
        text=''.join(part.get('text','') for part in result.get('candidates',[{}])[0].get('content',{}).get('parts',[]))
        parsed=None
        if body.json:
            try: parsed=__import__('json').loads(text)
            except Exception: parsed=None
        return {'text':text,'images':[],'json':parsed,'model':model}
    except httpx.TimeoutException: raise HTTPException(504,'انتهت مهلة استجابة Gemini')
    except httpx.HTTPError: raise HTTPException(502,'تعذر الاتصال بخدمة Gemini')

@app.post('/api/files/upload')
@app.post('/api/app/{project_id}/storage/upload')
async def upload_file(project_id: str = 'tajirly', file: UploadFile = File(...), private: str = Form('false'), user: User = Depends(current_user), db: Session = Depends(get_db)):
    root = os.getenv('UPLOAD_DIR','/app/uploads')
    os.makedirs(root, exist_ok=True)
    suffix = os.path.splitext(file.filename or '')[1][:12]
    key = f'{user.id}/{uuid.uuid4()}{suffix}'
    target = os.path.realpath(os.path.join(root, key))
    if not target.startswith(os.path.realpath(root) + os.sep): raise HTTPException(400,'مسار الملف غير صالح')
    os.makedirs(os.path.dirname(target), exist_ok=True)
    size=0
    try:
        with open(target,'wb') as out:
            while chunk := await file.read(1024*1024):
                size += len(chunk)
                if size > 25*1024*1024: raise HTTPException(413,'حجم الملف يتجاوز 25 ميجابايت')
                out.write(chunk)
    except Exception:
        if os.path.exists(target): os.remove(target)
        raise
    item=StoredFile(id=str(uuid.uuid4()),owner_id=user.id,filename=(file.filename or 'file').replace('\\','_').replace('/','_')[:255],content_type=file.content_type or 'application/octet-stream',storage_key=key,size=size)
    db.add(item); db.commit()
    base=os.getenv('PUBLIC_API_URL','').rstrip('/')
    url=f'{base}/media/{key}' if private.lower() != 'true' else f'{base}/api/files/{key}'
    return {'id':item.id,'key':key,'filename':item.filename,'contentType':item.content_type,'size':size,'url':url,'private':private.lower()=='true'}

@app.get('/api/files/{key:path}')
def download_private_file(key: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    root=os.path.realpath(os.getenv('UPLOAD_DIR','/app/uploads'))
    target=os.path.realpath(os.path.join(root,key))
    if not target.startswith(root+os.sep): raise HTTPException(400,'مسار غير صالح')
    item=db.scalar(select(StoredFile).where(StoredFile.owner_id==user.id,StoredFile.storage_key==key))
    if not item or not os.path.isfile(target): raise HTTPException(404,'الملف غير موجود')
    return FileResponse(target,media_type=item.content_type,filename=item.filename)

@app.get('/media/{key:path}')
def download_public_file(key: str):
    root=os.path.realpath(os.getenv('UPLOAD_DIR','/app/uploads'))
    target=os.path.realpath(os.path.join(root,key))
    if not target.startswith(root+os.sep) or not os.path.isfile(target): raise HTTPException(404,'الملف غير موجود')
    return FileResponse(target)

@app.on_event('startup')
def bootstrap_owner():
    if not settings.bootstrap_owner_email or not settings.bootstrap_owner_password: return
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email==settings.bootstrap_owner_email))
        if not user:
            db.add(User(id=new_id(),email=settings.bootstrap_owner_email,display_name='Tajirly Owner',password_hash=hash_password(settings.bootstrap_owner_password),role='owner')); db.commit()
