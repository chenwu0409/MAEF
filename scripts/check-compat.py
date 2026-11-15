#!/usr/bin/env python3
"""Offline snapshot check, never connects to a service or claims runtime PASS."""
import argparse,hashlib,json,sys
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--openapi',required=True);p.add_argument('--config-schema',required=True);p.add_argument('--output',default='.maef/evidence/compatibility-offline.json');a=p.parse_args()
root=Path(__file__).resolve().parents[1];out=(root/a.output).resolve()
if not out.is_relative_to(root) or out.exists():p.error('Output must be a new path inside extracted kit')
issues=[];digests={};docs={}
for key,name in [('openapi',a.openapi),('config',a.config_schema)]:
    path=Path(name).resolve()
    try:
        raw=path.read_bytes();digests[key]=hashlib.sha256(raw).hexdigest();docs[key]=json.loads(raw)
    except (OSError,ValueError) as e:issues.append(key+': '+type(e).__name__)
api=docs.get('openapi',{});paths=api.get('paths',{})
if not str(api.get('openapi','')).startswith('3.1'):issues.append('OpenAPI 3.1 required')
required={'/api/info':'get','/api/agent':'get','/api/session':'post','/api/event':'get'}
for path,method in required.items():
    op=paths.get(path,{}).get(method)
    if not isinstance(op,dict) or not op.get('responses'):issues.append(method.upper()+' '+path+' missing operation/responses')
config=docs.get('config',{})
if not isinstance(config,dict) or not config:issues.append('Empty config schema')
text=json.dumps(config)
for field in ('agents','permissions'):
    if '"'+field+'"' not in text:issues.append('V2 config field missing: '+field)
report={'snapshot_check':'BLOCKED' if issues else 'STRUCTURE_OBSERVED','runtime_compatibility':'NOT_RUN','digests':digests,'issues':issues,'required_manual_review':['OpenAPI parameters/request schemas/auth/events','installed binary and package declarations match snapshots','effective configuration including global/managed/agent layers','C03-C10 runtime tests per docs/compatibility-tests.md']}
out.parent.mkdir(parents=True,exist_ok=True)
with out.open('x',encoding='utf-8') as f:json.dump(report,f,ensure_ascii=False,indent=2)
print(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(2 if issues else 0)
