#!/usr/bin/env python3
"""Artifact-only validation: no application/runtime/approval enforcement claims."""
import copy,json,sys,datetime,re
from pathlib import Path
from jsonschema import Draft202012Validator,FormatChecker
checker=FormatChecker()
@checker.checks('date-time', raises=(ValueError,TypeError))
def strict_datetime(value):
    if not isinstance(value,str): return True
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})',value): return False
    parsed=datetime.datetime.fromisoformat(value.replace('Z','+00:00'))
    return parsed.utcoffset() is not None
root=Path(__file__).resolve().parents[1];validators={};count=0
for path in sorted((root/'schemas').glob('*.schema.json')):
    s=json.loads(path.read_text(encoding='utf-8'));Draft202012Validator.check_schema(s)
    validators[path.name.removesuffix('.schema.json')]=Draft202012Validator(s,format_checker=checker)
assert set(validators)=={'project-manifest','task-contract','agent-run','handoff','event-envelope','approval','security-finding','control-api'}
fixtures={}
for name,v in validators.items():
    fixtures[name]=json.loads((root/'examples'/f'{name}.json').read_text(encoding='utf-8'));v.validate(fixtures[name]);count+=1
negative=0
def reject(name,mutate):
    global negative
    data=copy.deepcopy(fixtures[name]);mutate(data)
    assert list(validators[name].iter_errors(data)),f'Negative unexpectedly accepted: {name}'
    negative+=1
for name in validators:
    reject(name,lambda d:d.update({'unknown_field':True}))
    version_key='api_version' if name=='control-api' else 'schema_version'
    reject(name,lambda d:d.update({version_key:'99.0.0'}))
    reject(name,lambda d:d.pop(version_key))
reject('project-manifest',lambda d:d['security'].update({'production_access':True}))
reject('project-manifest',lambda d:d['execution'].update({'target_max_concurrency':4}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['../escape']}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['C:/secret']}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['docs/../../secret']}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['\\\\host\\share']}))
reject('task-contract',lambda d:d['budget'].update({'max_retries':4}))
reject('agent-run',lambda d:d.update({'state':'succeeded','ended_at':None}))
reject('agent-run',lambda d:d.update({'state':'failed','ended_at':'2026-11-15T00:00:00Z','error':None}))
reject('event-envelope',lambda d:d.update({'sequence':0}))
reject('event-envelope',lambda d:d.update({'payload':{'approval_id':'approval-001'}}))
reject('approval',lambda d:d.update({'state':'approved','decision':None}))
reject('approval',lambda d:d.update({'state':'approved','decision':{'actor_type':'agent','actor_id':'builder','decided_at':'2026-11-15T00:00:00Z','reason':'self','verification_record':'x'}}))
reject('security-finding',lambda d:d.update({'state':'risk_accepted','approval_id':None}))
reject('security-finding',lambda d:d.update({'state':'verified','verification_evidence':[]}))
reject('handoff',lambda d:d.update({'created_at':'yesterday'}))
reject('handoff',lambda d:d.update({'created_at':'2026-02-30T00:00:00Z'}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['docs/evidence:stream']}))
board=json.loads((root/'.sop/tasks.json').read_text(encoding='utf-8'));assert board['schema_version']==2
ids=[t['id'] for t in board['tasks']];assert len(ids)==len(set(ids))
assert set(board['release']['required_task_ids'])<=set(ids)
required_ac=set(board['release']['required_ac_ids']);covered=set()
requirements=(root/'.sop/docs/requirements.md').read_text(encoding='utf-8')
for t in board['tasks']:
    assert t['phase'] in (0,1);assert t['status'] in ('planned','in_progress','blocked','done')
    assert t['verification'] in ('pending','partial','passed','blocked')
    assert not (t['status']=='done' and t['verification']!='passed')
    for f in ('ac_ids','implementation','tests','evidence'):assert isinstance(t[f],list) and t[f]
    assert set(t['depends_on'])<=set(ids);covered.update(t['ac_ids'])
    for ac in t['ac_ids']:assert ac in requirements
    for path in t['implementation']+t['tests']:
        assert (root/path.split('::')[0]).exists(),f'Declared preparation path missing: {path}'
assert required_ac<=covered
# Reject dependency cycles; do not pretend a schema checks scheduling.
pending={t['id']:set(t['depends_on']) for t in board['tasks']};done=set()
while pending:
    ready={k for k,v in pending.items() if v<=done};assert ready,'Dependency cycle'
    done|=ready
    for k in ready:del pending[k]
for path in root.rglob('*.json'):
    if any(part in {'.venv', 'node_modules', '.maef', 'dist', 'build', '.git'} for part in path.parts):
        continue
    json.loads(path.read_text(encoding='utf-8-sig'))
report={'schemas_meta_valid':len(validators),'positive_fixtures':count,'negative_mutations_rejected':negative,'task_cards':len(ids),'required_acs':len(required_ac),'dependencies':'acyclic','runtime_tests':'NOT_RUN','sop_L4':'NOT_RUN','human_approvals':'PENDING'}
print(json.dumps(report,indent=2))
