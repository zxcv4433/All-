#!/usr/bin/env python3
"""Import an export while preserving per-user ownership.
Example: python import_export.py /data/export --owner-map /data/owner-map.json
owner-map.json maps old Whacka user IDs to registered Tajirly email addresses.
"""
import argparse, json, sys
from pathlib import Path
from datetime import datetime
from sqlalchemy import select
from app.db import Base, engine, SessionLocal
from app.models import User, Record

p=argparse.ArgumentParser(); p.add_argument('export_dir'); p.add_argument('--owner-map', required=True); args=p.parse_args()
root=Path(args.export_dir); data_dir=root/'data'
if not data_dir.is_dir(): sys.exit('ERROR: expected data/ directory in export')
try: mapping=json.loads(Path(args.owner_map).read_text(encoding='utf-8-sig'))
except Exception as e: sys.exit(f'ERROR: cannot read owner map: {e}')
Base.metadata.create_all(engine)
with SessionLocal() as db:
    owners={}
    for old_id,email in mapping.items():
        user=db.scalar(select(User).where(User.email==str(email).lower()))
        if not user: sys.exit(f'ERROR: register {email} in Tajirly before import (legacy user {old_id})')
        owners[str(old_id)]=user.id
    totals={}; skipped={}
    for path in sorted(data_dir.glob('*.json')):
        try: rows=json.loads(path.read_text(encoding='utf-8-sig'))
        except Exception as e: print(f'SKIP {path.name}: {e}'); continue
        if not isinstance(rows,list): continue
        count=0; no_owner=0
        for item in rows:
            if not isinstance(item,dict) or not item.get('id'): continue
            legacy_owner=str(item.get('ownerId') or (item.get('data') or {}).get('ownerId') or '')
            owner_id=owners.get(legacy_owner)
            if not owner_id:
                no_owner+=1; continue
            rid=str(item['id']); payload=item.get('data') or {}
            row=db.scalar(select(Record).where(Record.owner_id==owner_id,Record.collection==path.stem,Record.record_id==rid))
            if row: row.payload=payload
            else:
                row=Record(collection=path.stem,owner_id=owner_id,record_id=rid,payload=payload)
                for src,dst in [('createdAt','created_at'),('updatedAt','updated_at')]:
                    if item.get(src):
                        try: setattr(row,dst,datetime.fromisoformat(item[src].replace('Z','+00:00')))
                        except Exception: pass
                db.add(row)
            count+=1
        db.commit(); totals[path.stem]=count
        if no_owner: skipped[path.stem]=no_owner
        print(f'IMPORTED {path.stem}: {count}; SKIPPED_NO_OWNER: {no_owner}')
print('DONE',json.dumps({'collections':totals,'total_records':sum(totals.values()),'skipped_unmapped':skipped},ensure_ascii=False))
