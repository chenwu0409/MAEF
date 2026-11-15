import argparse,json
from pathlib import Path
from jsonschema import validators,FormatChecker
from referencing import Registry
from referencing.exceptions import NoSuchResource
p=argparse.ArgumentParser();p.add_argument('--schema',required=True);p.add_argument('--config',required=True);a=p.parse_args()
schema=json.loads(Path(a.schema).read_text(encoding='utf-8-sig'));config=json.loads(Path(a.config).read_text(encoding='utf-8-sig'))
def deny_remote(uri):
    raise NoSuchResource(ref=uri)
validator=validators.validator_for(schema)
validator.check_schema(schema)
validator(schema,format_checker=FormatChecker(),registry=Registry(retrieve=deny_remote)).validate(config)
print('Config structural validation passed; effective permissions/runtime NOT_RUN')
