#!/usr/bin/env python3
"""Copy Whacka export files to standalone storage and rewrite exported JSON image URLs.
Run with UPLOAD_DIR and PUBLIC_API_URL set. Private app-documents are copied into
per-user directories and registered in the standalone database.
"""
import argparse, csv, json, os, shutil, uuid
from pathlib import Path
from sqlalchemy import select
from app.db import Base, engine, SessionLocal
from app.models import User, StoredFile

p=argparse.ArgumentParser(); p.add_argument('export_dir'); p.add_argument('--owner-map', required=True); args=p.parse_args()
root=Path(args.export_dir); files_dir=root/'files'; index=files_dir/'index.csv'
if not index.exists(): raise SystemExit('files/index.csv not found')
owner_map=json.loads(Path(args.owner_map).read_text(encoding='utf-8-sig'))
upload=Path(os.getenv('UPLOAD_DIR','./uploads')).resolve(); upload.mkdir(parents=True,exist_ok=True)
base=os.getenv('PUBLIC_API_URL','').rstrip('/')
if not base: raise SystemExit('PUBLIC_API_URL must be set to the deployed API origin')
Base.metadata.create_all(engine)
url_map={}; copied=0; private=0
with SessionLocal() as db, index.open(encoding='utf-8-sig',newline='') as f:
    for row in csv.DictReader(f):
        src=root/row['path_in_zip']
        if not src.is_file(): continue
        bucket=row.get('bucket',''); storage_path=row.get('storage_path','')
        if bucket=='app-images' and row.get('public_url'):
            key=f'public/{bucket}/{storage_path}'
            dest=(upload/key).resolve(); dest.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(src,dest)
            url_map[row['public_url']]=f'{base}/media/{key}'
        else:
            legacy_owner=row.get('uploaded_by','')
            email=owner_map.get(legacy_owner)
            if not email: continue
            user=db.scalar(select(User).where(User.email==email.lower()))
            if not user: raise SystemExit(f'Create Tajirly account for {email} before migrating private files')
            ext=Path(row.get('name') or src.name).suffix[:12]
            key=f'{user.id}/{uuid.uuid4()}{ext}'
            dest=(upload/key).resolve(); dest.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(src,dest)
            db.add(StoredFile(id=str(uuid.uuid4()),owner_id=user.id,filename=(row.get('name') or src.name)[:255],content_type=row.get('content_type') or 'application/octet-stream',storage_key=key,size=dest.stat().st_size))
            private+=1
        copied+=1
    db.commit()
# Rewrite exported public image URLs in all collection JSON files in place.
rewritten=0
for path in (root/'data').glob('*.json'):
    try: raw=path.read_text(encoding='utf-8-sig')
    except Exception: continue
    new=raw
    for old,new_url in url_map.items(): new=new.replace(old,new_url)
    if new!=raw: path.write_text(new,encoding='utf-8'); rewritten+=1
print(json.dumps({'copied_files':copied,'private_files_registered':private,'collections_with_rewritten_urls':rewritten,'public_urls_rewritten':len(url_map)},ensure_ascii=False))
