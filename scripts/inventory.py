#!/usr/bin/env python3
"""Read-only tool/version probes. Writes only a new report under this kit."""
import argparse,datetime,json,platform,shutil,subprocess
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--output',default='.maef/evidence/inventory.json');a=p.parse_args()
root=Path(__file__).resolve().parents[1];out=(root/a.output).resolve()
if not out.is_relative_to(root):p.error('Output must stay in extracted kit')
if out.exists():p.error('Refusing to overwrite report; choose a new output')
tools={}
for name,args in [('python',['--version']),('node',['--version']),('pnpm',['--version']),('git',['--version']),('opencode',['--version'])]:
    exe=shutil.which(name)
    if not exe:tools[name]={'status':'MISSING'};continue
    try:
        # Version argument only, no shells or package-manager install invocations.
        cmd=[exe,*args]
        if Path(exe).suffix.lower() in ('.cmd','.bat'):
            tools[name]={'status':'MANUAL_REQUIRED','path':exe,'reason':'Shell shim not executed; run version manually in isolated environment'};continue
        r=subprocess.run(cmd,capture_output=True,text=True,timeout=15,encoding='utf-8',errors='replace')
        tools[name]={'path':exe,'status':'OBSERVED' if r.returncode==0 else 'ERROR','exit_code':r.returncode,'output':(r.stdout+r.stderr).strip()[:1000]}
    except (OSError,subprocess.TimeoutExpired) as e:tools[name]={'path':exe,'status':'ERROR','error':type(e).__name__}
result={'schema_version':'0.1.0','collected_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'os':platform.system()+' '+platform.release(),'architecture':platform.machine(),'tools':tools,'secret_values_collected':False,'repository_mutations':False,'compatibility':'NOT_RUN'}
out.parent.mkdir(parents=True,exist_ok=True)
with out.open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print('Inventory saved:',out,'; compatibility NOT_RUN')
