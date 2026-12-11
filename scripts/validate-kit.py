#!/usr/bin/env python3
"""Artifact-only validation: no application/runtime/approval enforcement claims."""
import copy,json,sys,datetime,re,os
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
assert set(validators)=={'project-manifest','task-contract','agent-run','handoff','event-envelope','approval','security-finding','control-api','work-loop-intent','work-loop-report','work-loop-run','work-loop-envelope','coding-team-baseline','round-spec','budget-grant','batch-plan','batch-approval'}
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
reject('budget-grant',lambda d:d.update({'additional_dispatches':-1}))
reject('budget-grant',lambda d:d.update({'extend_ms':86400001}))
reject('budget-grant',lambda d:d.update({'expected_total':1.5}))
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
reject('work-loop-intent',lambda d:d.update({'decision':'builder'}))
reject('work-loop-intent',lambda d:d.update({'target_role':'orchestrator'}))
reject('work-loop-intent',lambda d:d.update({'unknown_effects':[]}))
reject('work-loop-intent',lambda d:d.update({'run_id':'run example'}))
reject('work-loop-report',lambda d:d.update({'role':'reviewer'}))
reject('work-loop-report',lambda d:d.update({'outcome':'signed_off'}))
reject('work-loop-report',lambda d:d.pop('summary'))
reject('work-loop-run',lambda d:d.update({'state':'running'}))
reject('work-loop-run',lambda d:d['budget'].update({'total':-1}))
reject('work-loop-run',lambda d:d['dispatches'][0].pop('message_key'))
reject('work-loop-run',lambda d:d['dispatches'][0].update({'status':'sent_and_done'}))
reject('work-loop-run',lambda d:d.update({'pauses':[{'pause_id':'p1'}]}))
reject('work-loop-run',lambda d:d['policy'].update({'files':[42]}))
reject('work-loop-run',lambda d:d['policy'].update({'unknown':True}))
reject('task-contract',lambda d:d.update({'allowed_write_paths':['docs/evidence:stream']}))
# The repair package 1 closed the boundary of the work-loop contracts:
# the run carries its deadlines, the policy carries them as well, and a
# field that only the prototype chain carries is refused like any other
# unknown field.
reject('work-loop-run',lambda d:d.update({'state':'terminated'}))
reject('work-loop-run',lambda d:d['policy'].update({'wall_clock_ms':0}))
reject('work-loop-run',lambda d:d['policy'].update({'request_timeout_ms':0}))
reject('work-loop-run',lambda d:d['policy'].pop('wall_clock_ms'))
reject('work-loop-run',lambda d:d['policy'].pop('request_timeout_ms'))
reject('work-loop-run',lambda d:d.update({'started_at':'not-a-date'}))
reject('work-loop-run',lambda d:d.update({'deadline_at':'2026-02-30T00:00:00Z'}))
reject('work-loop-run',lambda d:d['dispatches'][0].pop('status'))
reject('work-loop-run',lambda d:d.update({'__proto__':{'state':'completed'}}))
reject('work-loop-intent',lambda d:d.update({'__proto__':{'decision':'summarize'}}))
reject('work-loop-report',lambda d:d.update({'__proto__':{'role':'guardian'}}))
reject('work-loop-report',lambda d:d.update({'constructor':{'role':'guardian'}}))
# The repair package 2 closed the budget of the first dispatch: a run
# whose budget does not pay for its first dispatch does not exist, so the
# contract of a run does not accept a budget of zero.
reject('work-loop-run',lambda d:d['budget'].update({'total':0}))
reject('work-loop-run',lambda d:d['budget'].update({'reserved':-1}))
reject('work-loop-run',lambda d:d['budget'].update({'consumed':-1}))
# The envelope contract of the host: a report without its content is not a
# handover, and a report that carries a field of its own is refused.
reject('work-loop-envelope',lambda d:d['reports'][0].pop('summary'))
reject('work-loop-envelope',lambda d:d['reports'][0].update({'report_id':'rpt other'}))
reject('work-loop-envelope',lambda d:d['reports'][0].update({'role':'orchestrator'}))
reject('work-loop-envelope',lambda d:d.update({'kind':'handoff'}))
# The normative asset of the coding team baseline: the structure of the one
# editable authority of the rules of the three roles.
reject('coding-team-baseline',lambda d:d['roles'].pop('guardian'))
reject('coding-team-baseline',lambda d:d['common_rules'][0].update({'id':'BASE-1'}))
reject('coding-team-baseline',lambda d:d['common_rules'][0].pop('text'))
reject('coding-team-baseline',lambda d:d['roles']['builder'].pop('forbidden'))
reject('coding-team-baseline',lambda d:d['roles']['guardian'].update({'unknown_field':True}))
reject('coding-team-baseline',lambda d:d['source'].update({'sha256':'not-a-digest'}))
# The review fix bound the asset to the approval that a human gave and the
# envelope to the material of the project rules. The structure of both is
# checked here; the agreement with the anchor and the content of the
# delivered material are checked by the loader of the host.
reject('coding-team-baseline',lambda d:d.pop('effective'))
reject('coding-team-baseline',lambda d:d['effective'].pop('content_sha256'))
reject('coding-team-baseline',lambda d:d['effective'].update({'content_sha256':'not-a-digest'}))
reject('coding-team-baseline',lambda d:d['effective'].update({'anchor':''}))
reject('coding-team-baseline',lambda d:d['effective'].update({'approved_version':'99.0'}))
reject('coding-team-baseline',lambda d:d['project_rules'][0].pop('kind'))
reject('coding-team-baseline',lambda d:d['project_rules'][0].update({'kind':'ledger'}))
reject('work-loop-envelope',lambda d:d['role_profile'].pop('project_rule_views'))
reject('work-loop-envelope',lambda d:d['role_profile']['project_rule_views'][0].pop('content'))
reject('work-loop-envelope',lambda d:d['role_profile']['project_rule_views'][0].update({'sha256':'not-a-digest'}))
reject('work-loop-envelope',lambda d:d['role_profile']['project_rule_views'][0].update({'scope':'whole_ledger'}))
reject('work-loop-envelope',lambda d:d['role_profile']['project_rules'][0].pop('kind'))
# The contract of the spec of a round: the structure is checked by the schema
# and the rules that a schema cannot express are checked here. The two ports
# of a round have to be different, the ledger of the attempt and the data of
# the isolated instance have to live inside the approved temporary root and
# the evidence of the round has to live inside the runtime data root. A round
# of the newer releases names a runtime root: the whole life of the round is
# inside it, and nothing of the round lies in the business project or in the
# read only installation. A spec of the older releases names no runtime root:
# it keeps the rule of the past, that the evidence lives inside the framework
# root.
def round_spec_problems(data):
    problems=[]
    def inside(root,target):
        r=os.path.normpath(str(root)).replace('\\','/').rstrip('/').lower()
        t=os.path.normpath(str(target)).replace('\\','/').rstrip('/').lower()
        return bool(r) and t!=r and t.startswith(r+'/')
    if data.get('instance_port')==data.get('core_port'):
        problems.append('the instance port and the Core port of the round are the same')
    runtime_root=data.get('runtime_root')
    if runtime_root:
        if not inside(runtime_root,data.get('evidence_dir','')):
            problems.append('the evidence directory of the round is not inside the runtime data root')
        if not inside(runtime_root,data.get('temp_root','')):
            problems.append('the temporary root of the round is not inside the runtime data root')
        project_dir=data.get('project_dir','')
        install_root=data.get('install_root') or ''
        for label,path in (('the evidence directory of the round',data.get('evidence_dir','')),
                           ('the temporary root of the round',data.get('temp_root','')),
                           ('the data of the isolated instance',data.get('instance_data_dir','')),
                           ('the ledger of the attempt',data.get('attempt_ledger',''))):
            if install_root and inside(install_root,path):
                problems.append(f'{label} is inside the installation directory, which is read only')
            if inside(project_dir,path):
                problems.append(f'{label} is inside the project directory of the business')
    else:
        framework_root=data.get('framework_root') or data.get('project_dir','')
        if not inside(framework_root,data.get('evidence_dir','')):
            problems.append('the evidence directory of the round is not inside the framework directory')
    if not inside(data.get('temp_root',''),data.get('instance_data_dir','')):
        problems.append('the data of the isolated instance is not inside the approved temporary root')
    if not inside(data.get('temp_root',''),data.get('attempt_ledger','')):
        problems.append('the ledger of the attempt is not inside the approved temporary root')
    for role in ('orchestrator','builder','guardian'):
        if data.get('roles',{}).get(role,{}).get('network'):
            problems.append(f'the role {role} of the round was granted a host')
    return problems
def reject_semantic(mutate,fragment):
    global negative
    data=copy.deepcopy(fixtures['round-spec']);mutate(data)
    problems=round_spec_problems(data)
    assert any(fragment in problem for problem in problems),f'Semantic negative unexpectedly accepted: {fragment}'
    negative+=1
reject('round-spec',lambda d:d.pop('roles'))
reject('round-spec',lambda d:d['roles']['builder'].update({'network':['https://example.invalid']}))
reject('round-spec',lambda d:d['provider']['native_binary'].update({'sha256':'not-a-digest'}))
reject_semantic(lambda d:d.update({'core_port':d['instance_port']}),'the instance port and the Core port of the round are the same')
reject_semantic(lambda d:d.update({'evidence_dir':'C:/somewhere-else/evidence'}),'the evidence directory of the round is not inside the runtime data root')
reject_semantic(lambda d:d.update({'temp_root':'C:/somewhere-else/runs'}),'the temporary root of the round is not inside the runtime data root')
reject_semantic(lambda d:d.update({'evidence_dir':d['project_dir']+'/evidence'}),'the evidence directory of the round is inside the project directory of the business')
reject_semantic(lambda d:d.update({'instance_data_dir':'C:/somewhere-else/instance-data'}),'the data of the isolated instance is not inside the approved temporary root')
reject_semantic(lambda d:d.update({'attempt_ledger':'C:/somewhere-else/attempt.json'}),'the ledger of the attempt is not inside the approved temporary root')
# The verifiable delivery of the version 0.2.0 of the report: the fixture
# of the report is the one of the version 0.2.0 since the contract of the
# report was switched, and the negative mutations below are the ones the
# new structure has to refuse. Each of them is refused for its own reason:
# the check below names the reason it expects, so that a mutation that is
# refused for another reason does not pass for a proof.
def reject_with(name,mutate,keyword):
    global negative
    data=copy.deepcopy(fixtures[name]);mutate(data)
    errors=list(validators[name].iter_errors(data))
    assert errors,f'Negative unexpectedly accepted: {name}'
    assert any(error.validator==keyword for error in errors),f'Negative refused for the wrong reason: {name} ({keyword})'
    negative+=1
def without(entry,field):
    return {k:v for k,v in entry.items() if k!=field}
reject_with('work-loop-report',lambda d:d['artifacts'].__setitem__(0,without(d['artifacts'][0],'path')),'required')
reject_with('work-loop-report',lambda d:d['artifacts'].__setitem__(0,{**d['artifacts'][0],'kind':'folder'}),'enum')
reject_with('work-loop-report',lambda d:d['artifacts'].__setitem__(0,without(d['artifacts'][0],'kind')),'required')
reject_with('work-loop-report',lambda d:d['artifacts'].__setitem__(0,without(d['artifacts'][0],'version')),'required')
reject_with('work-loop-report',lambda d:d['test_evidence'].__setitem__(0,{**d['test_evidence'][0],'exit_code':'0'}),'type')
reject_with('work-loop-report',lambda d:d.update({'ac_refs':[]}),'minItems')
reject_with('work-loop-report',lambda d:d['artifacts'].__setitem__(0,{**d['artifacts'][0],'unknown_field':True}),'additionalProperties')
# The structured findings of the version 0.3.0 of the report: a finding that
# names no criterion, no evidence, no severity or no action is refused, and
# a finding that carries a field of its own is refused as well. Each of them
# is refused for its own reason.
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'ac_refs')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'evidence')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'severity')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'recommended_action')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'reviewed_version')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'status')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0],'summary')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,{**d['findings'][0],'severity':'blocker_of_the_blocker'}),'enum')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,{**d['findings'][0],'unknown_field':True}),'additionalProperties')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0]['evidence'],'reproduction')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,without(d['findings'][0]['evidence'],'observed')),'required')
reject_with('work-loop-report',lambda d:d['findings'].__setitem__(0,{**d['findings'][0],'evidence':{**d['findings'][0]['evidence'],'unknown_field':True}}),'additionalProperties')
reject_with('work-loop-report',lambda d:d.update({'verification_plan':{**d['verification_plan'],'unknown_field':True}}),'additionalProperties')
reject_with('work-loop-report',lambda d:d.update({'verification_plan':{**d['verification_plan'],'assumptions':'not-a-list'}}),'type')
reject_with('work-loop-report',lambda d:d.update({'verification_plan':without(d['verification_plan'],'routes')}),'required')
# The channel of the requests of the reviewer: a request that names no
# command, no purpose, or that carries a field of its own is refused, and
# so is a channel that names no field of the report.
reject_with('work-loop-report',lambda d:d['command_requests'].__setitem__(0,without(d['command_requests'][0],'command')),'required')
reject_with('work-loop-report',lambda d:d['command_requests'].__setitem__(0,without(d['command_requests'][0],'purpose')),'required')
reject_with('work-loop-report',lambda d:d['command_requests'].__setitem__(0,{**d['command_requests'][0],'unknown_field':True}),'additionalProperties')
reject_with('work-loop-report',lambda d:d['command_requests'].__setitem__(0,{**d['command_requests'][0],'command':''}),'minLength')
reject_with('work-loop-report',lambda d:d.update({'command_requests':'not-a-list'}),'type')
reject_with('task-contract',lambda d:d.update({'command_request_channel':without(d['command_request_channel'],'report_field')}),'required')
reject_with('task-contract',lambda d:d.update({'command_request_channel':without(d['command_request_channel'],'rule')}),'required')
reject_with('task-contract',lambda d:d.update({'command_request_channel':{**d['command_request_channel'],'unknown_field':True}}),'additionalProperties')
reject_with('task-contract',lambda d:d.update({'command_request_channel':{**d['command_request_channel'],'available':False}}),'const')
# The plan of the round in the version 0.2.0 of the intent: a plan that
# names no route of the verification, no task, no goal or no expected
# artifact is refused, and a plan that carries a field of its own is
# refused as well.
reject_with('work-loop-intent',lambda d:d.update({'plan':without(d['plan'],'goal')}),'required')
reject_with('work-loop-intent',lambda d:d.update({'plan':without(d['plan'],'tasks')}),'required')
reject_with('work-loop-intent',lambda d:d.update({'plan':without(d['plan'],'verification')}),'required')
reject_with('work-loop-intent',lambda d:d.update({'plan':without(d['plan'],'expected_artifacts')}),'required')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'tasks':[]}}),'minItems')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'verification':[]}}),'minItems')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'unknown_field':True}}),'additionalProperties')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'tasks':[{**d['plan']['tasks'][0],'role':'orchestrator'}]}}),'enum')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'tasks':[{**d['plan']['tasks'][0],'unknown_field':True}]}}),'additionalProperties')
reject_with('work-loop-intent',lambda d:d.update({'plan':{**d['plan'],'verification':[{**d['plan']['verification'][0],'unknown_field':True}]}}),'additionalProperties')
# The handover of the version 0.6.0 of the envelope carries the structured
# findings of the version 0.3.0 of the report: a finding that names no
# criterion is refused there as well, because the handover carries the
# structure of the finding and not a text about it.
reject_with('work-loop-envelope',lambda d:d['reports'][0]['findings'].__setitem__(0,without(d['reports'][0]['findings'][0],'ac_refs')),'required')
reject_with('work-loop-envelope',lambda d:d['reports'][0]['findings'].__setitem__(0,without(d['reports'][0]['findings'][0],'evidence')),'required')
# The three rulings of the fifth round of the owner. Their surfaces are the
# normative asset of the three roles, the channel of the requests of the
# reviewer, and the plan of the round. Each negative below is refused for
# its own reason.
# 1. The request channel of the reviewer (裁定①): the role of the asset
# carries the channel in its own words, and the anchor of the approval
# names the same version and the same words.
reject_with('coding-team-baseline',lambda d:d['roles']['guardian'].update({'must_do':[]}),'minItems')
reject_with('coding-team-baseline',lambda d:d['roles']['guardian']['must_do'].__setitem__(0,''),'minLength')
reject_with('coding-team-baseline',lambda d:d['roles']['guardian']['forbidden'].__setitem__(0,''),'minLength')
reject_with('coding-team-baseline',lambda d:d['roles']['orchestrator'].update({'title':''}),'minLength')
reject_with('task-contract',lambda d:d['command_request_channel'].update({'rule':''}),'minLength')
reject_with('task-contract',lambda d:d['command_request_channel'].update({'report_field':''}),'minLength')
reject_with('task-contract',lambda d:d['command_request_channel'].update({'available':'yes'}),'const')
reject_with('work-loop-report',lambda d:d['command_requests'][0].update({'expected_outputs':'not-a-list'}),'type')
# 2. The plan of the round (裁定③): the structure of the plan is checked
# and its depth is not: a plan that names no route, no task or no
# artifact is refused, and a field of its own is refused as well.
reject_with('work-loop-intent',lambda d:d['plan']['tasks'].__setitem__(0,without(d['plan']['tasks'][0],'objective')),'required')
reject_with('work-loop-intent',lambda d:d['plan']['tasks'].__setitem__(0,without(d['plan']['tasks'][0],'role')),'required')
reject_with('work-loop-intent',lambda d:d['plan']['verification'].__setitem__(0,without(d['plan']['verification'][0],'route')),'required')
reject_with('work-loop-intent',lambda d:d['plan']['expected_artifacts'].__setitem__(0,without(d['plan']['expected_artifacts'][0],'path')),'required')
reject_with('work-loop-intent',lambda d:d['plan']['expected_artifacts'].__setitem__(0,without(d['plan']['expected_artifacts'][0],'kind')),'required')
# The batch level of a project (项目级连续推进): the plan of a batch and the
# approval of the owner are two contracts of the repository root, and both
# are refused when they carry a field of their own, a version nobody
# declared, or a decision of an agent where the decision of a human belongs.
reject('batch-plan',lambda d:d['tasks'][0].update({'scope':{'files':[''],'commands':[],'network':[]}}))
reject('batch-plan',lambda d:d.update({'stop_conditions':{'max_rework':0,'budget_warn_percent':60,'budget_stop_percent':85,'batch_expires_at':'2026-12-27T00:00:00Z'}}))
reject('batch-plan',lambda d:d.update({'acceptance':{'mode':'every_task','human_tasks':[]}}))
reject('batch-plan',lambda d:d['tasks'][0].update({'budget':{'dispatches':0,'wall_clock_ms':3600000}}))
reject('batch-approval',lambda d:d.update({'state':'approved','decision':{'actor_type':'agent','actor_id':'builder','decided_at':'2026-11-27T10:00:00Z','reason':'self','verification_record':'x'}}))
reject('batch-approval',lambda d:d.update({'decision':{'actor_type':'human','actor_id':'owner','decided_at':'2026-11-27T10:00:00Z','reason':'ok','verification_record':'x','unknown':True}}))
reject('batch-approval',lambda d:d.update({'plan_sha256':'not-a-digest'}))
reject('batch-approval',lambda d:d.update({'expires_at':'2026-02-30T00:00:00Z'}))
# The normative asset of the repository itself: the file that the host
# reads is checked against the same contract as the example, and the
# anchor of its approval names the same version and the same words. This
# is a check of two files of the repository, not a claim that a human
# approved anything.
asset=json.loads((root/'policies/coding-team.json').read_text(encoding='utf-8'))
validators['coding-team-baseline'].validate(asset)
anchor=json.loads((root/'policies/coding-team.approval.json').read_text(encoding='utf-8'))
assert anchor['approved_version']==asset['baseline_version'],'the anchor and the asset name different versions'
assert anchor['approved_content_sha256']==asset['effective']['content_sha256'],'the anchor and the asset name different content'
assert anchor['approval']==asset['source']['approval'],'the anchor and the asset name different words of the approval'
assert anchor['approval_document']==asset['source']['document'],'the anchor and the asset name different documents'
# The channel of the requests of the reviewer is written in the norm of the
# reviewer itself, and the Orchestrator is forbidden to suppress it: the
# words are in the asset, not only in the code of the host.
assert any('command_requests' in item for item in asset['roles']['guardian']['must_do']),'the norm of the reviewer does not name the channel of the requests'
assert any('申请' in item for item in asset['roles']['guardian']['forbidden']),'the norm of the reviewer does not forbid swallowing a request'
assert any('压制' in item for item in asset['roles']['orchestrator']['forbidden']),'the norm of the Orchestrator does not forbid suppressing a request'
# The reference of a contract that names a schema of the root that does not
# exist is refused by the loader of the host, not by the structure of the
# asset: the check lives where the asset is read.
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
    # The column that names the acceptance entries of ONE round (裁定②的
    # 验收条目子集): it is a non-empty list of texts, and every entry of
    # it is an entry of the card. A column that names an entry the card
    # does not hold is a ledger that says two things at once.
    if 'round_acceptance_ac_ids' in t:
        subset=t['round_acceptance_ac_ids']
        assert isinstance(subset,list) and subset,f"The column of the round of the card {t['id']} is empty"
        assert all(isinstance(x,str) and x.strip() for x in subset),f"The column of the round of the card {t['id']} names a non-text"
        assert set(subset)<=set(t['ac_ids']),f"The column of the round of the card {t['id']} names entries the card does not hold"
    for path in t['implementation']+t['tests']:
        assert (root/path.split('::')[0]).exists(),f'Declared preparation path missing: {path}'
assert required_ac<=covered
assert any('round_acceptance_ac_ids' in t for t in board['tasks']),'No card of the ledger names the acceptance entries of a round'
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
# The triage of the risks (裁定 G-4): a risk that is only written down is a
# risk that nobody has decided on. Every risk registered from R-FIX-138 on is
# routed exactly once, and the routing is checked here: the class is out of a
# closed vocabulary, the id exists in the ledger of the risks, a decision that
# waits for the owner may not be written as a decision, and a row that is
# closed by a rule may not wait.
RISK_TRIAGE_MIN=138
triage_path=root/'.sop/docs/risk-triage.md'
assert triage_path.exists(),'The triage of the risks is absent'
triage=triage_path.read_text(encoding='utf-8')
risk_text=(root/'.sop/docs/risk.md').read_text(encoding='utf-8')
risk_numbers={int(n) for n in re.findall(r'R-FIX-(\d+)',risk_text)}
triage_classes={'owner_decision','rule_closed','fix_owed'}
triage_rows=[]
for line in triage.split('\n'):
    if not line.startswith('| R-FIX-'):continue
    cells=[cell.strip() for cell in line.strip().strip('|').split('|')]
    assert len(cells)>=5,f'A row of the triage does not have five cells: {line[:60]}'
    triage_rows.append(cells)
assert triage_rows,'The triage of the risks holds no row'
assert f'R-FIX-{RISK_TRIAGE_MIN}' in triage,'The triage does not name the threshold of its scope'
triage_numbers=set()
for cells in triage_rows:
    rid,cls,basis,decision=cells[0],cells[1],cells[2],cells[3]
    assert re.fullmatch(r'R-FIX-\d+',rid),f'A row of the triage does not name a risk: {rid}'
    number=int(rid.rsplit('-',1)[1])
    assert number in risk_numbers,f'The triage names a risk that the ledger does not hold: {rid}'
    assert number not in triage_numbers,f'The risk {rid} is routed twice'
    triage_numbers.add(number)
    assert cls in triage_classes,f'The triage uses a class outside its vocabulary: {cls}'
    assert basis,f'The triage row {rid} names no ground'
    assert decision,f'The triage row {rid} names no decision'
    if cls=='owner_decision':
        assert '待' in decision,f'The triage row {rid} does not wait for the owner'
        assert '已批准' not in decision,f'The triage row {rid} writes a decision of the owner that was not given'
    else:
        assert '待' not in decision,f'The triage row {rid} is closed and still waits'
assert {n for n in risk_numbers if n>=RISK_TRIAGE_MIN}<=triage_numbers,'A risk of the scope is not routed'
# The local extension of the pinned SOP runtime (R-FIX-252). The runtime is
# an external pinned artifact and `init` copies the pinned package over it, so
# the extension this project adds to it used to vanish silently: the
# declaration stayed in the repository, the books stopped being checked, and
# nothing said so. The extension is written down as replayable data under
# `scripts/sop-local-extension/`, so a lost extension is a fact the gate can
# see. It is checked here, not asserted in prose.
_extension_dir=root/'scripts/sop-local-extension'
assert (_extension_dir/'manifest.json').exists(),'The manifest of the local SOP extension is absent'
assert (_extension_dir/'extension.py').exists(),'The replay rules of the local SOP extension are absent'
assert (_extension_dir/'apply.py').exists(),'The replay script of the local SOP extension is absent'
assert (_extension_dir/'blocks/checked_documents.py').exists(),'The block of the local SOP extension is absent'
import importlib.util as _ilu
_espec=_ilu.spec_from_file_location('maef_sop_extension',_extension_dir/'extension.py')
_emodule=_ilu.module_from_spec(_espec);_espec.loader.exec_module(_emodule)
_manifest=_emodule.load_manifest()
assert _manifest.get('schema_version')==1,'The manifest of the local SOP extension names no schema'
assert _manifest.get('pinned',{}).get('sha256'),'The manifest of the local SOP extension pins no file'
_runtime_path=root/_manifest['runtime']['path']
assert _runtime_path.exists(),'The pinned SOP runtime is absent'
_runtime_lines=_emodule.read_lines(str(_runtime_path))
try:
    _base_lines=_emodule.remove_operations(_runtime_lines,_manifest)
except _emodule.ExtensionError as _error:
    raise AssertionError('The local extension of the pinned runtime is not where it belongs: %s'%_error)
import hashlib as _hl
_base_digest=_hl.sha256(('\n'.join(_base_lines)+'\n').encode('utf-8')).hexdigest()
assert _base_digest==_manifest['pinned']['sha256'],'The pinned runtime without the local extension is not the pinned file'
try:
    _replayed=_emodule.apply_operations(_base_lines,_manifest)
except _emodule.ExtensionError as _error:
    raise AssertionError('The local extension of the pinned runtime cannot be replayed: %s'%_error)
assert _replayed==_runtime_lines,'Replaying the local extension does not reproduce the runtime byte for byte'
# The compression regression set (B4 of the plan of 2026-11-26): the gate
# holds the set itself and the baseline it was measured against. A question
# whose words are no longer in the record it names has rotted, and a set
# that has rotted scores summaries against facts that no longer exist, so
# the gate refuses it. The baseline is read here, not measured here: the
# measurement needs the store of the runtime and is a reading, not a
# structural property.
compression_root=root/'scripts/compression-regression'
assert (compression_root/'questions.json').exists(),'The compression regression set is absent'
assert (compression_root/'check.py').exists(),'The check of the compression regression set is absent'
assert (compression_root/'baseline.json').exists(),'The baseline of the compression regression set is absent'
import importlib.util
_spec=importlib.util.spec_from_file_location('maef_compression_check',compression_root/'check.py')
_module=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(_module)
_ok,_problems,_data=_module.check_fixture()
assert _ok,'The compression regression set has rotted: '+'; '.join(_problems)
_questions=_data['questions']
assert len(_questions)==20,'The compression regression set does not hold twenty questions'
_groups={}
for _question in _questions:
    assert _question.get('since'),f'A question of the compression regression set names no day: {_question["id"]}'
    assert _question.get('group'),f'A question of the compression regression set names no group: {_question["id"]}'
    _groups.setdefault(_question['group'],0);_groups[_question['group']]+=1
_baseline=json.loads((compression_root/'baseline.json').read_text(encoding='utf-8'))
assert _baseline.get('schema')=='maef.compression-regression-baseline/1','The baseline of the compression regression set names no schema'
assert _baseline.get('questions')==len(_questions),'The baseline of the compression regression set does not match the set'
assert _baseline.get('groups'),'The baseline of the compression regression set holds no group'
for _key,_group in _baseline['groups'].items():
    assert _group.get('samples',0)>0,f'The baseline group {_key} holds no sample'
    assert 0<=_group.get('mean_error_rate',-1)<=1,f'The baseline group {_key} holds no error rate'
report={'schemas_meta_valid':len(validators),'positive_fixtures':count,'negative_mutations_rejected':negative,'task_cards':len(ids),'required_acs':len(required_ac),'risk_triage_rows':len(triage_rows),'compression_regression_questions':len(_questions),'compression_regression_groups':len(_baseline['groups']),'sop_local_extension':_manifest['extension_id'],'dependencies':'acyclic','runtime_tests':'NOT_RUN','sop_L4':'NOT_RUN','human_approvals':'PENDING'}
print(json.dumps(report,indent=2))
