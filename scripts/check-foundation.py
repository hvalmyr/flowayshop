from pathlib import Path
import re
root = Path(__file__).resolve().parents[1]
names = ['PRODUCT','REQUIREMENTS','ARCHITECTURE','DESIGN_SYSTEM','USER_FLOWS','BACKLOG','ROADMAP','DATA_MODEL','MIGRATION','SECURITY','ACCEPTANCE','DEPLOYMENT','DECISIONS','STATUS']
for name in names:
    p = root / 'docs' / (name + '.md')
    assert p.is_file() and len(p.read_text()) > 100, p
for name in ['README.md','AGENTS.md','CHANGELOG.md','.gitignore','.env.example','docs/adr/001-commerce-core.md','apps/storefront/README.md','apps/commerce/README.md']:
    assert (root / name).is_file(), name
tasks = {}
for line in (root/'docs/BACKLOG.md').read_text().splitlines():
    if not re.match(r'^\| [FDSCUAWMQ]-\d+ \|',line): continue
    fields = [s.strip() for s in line.strip('|').split('|')]
    assert len(fields)==7, fields
    key, priority, milestone, deps, title, acceptance, status = fields
    assert key not in tasks and priority in {'P0','P1','P2'} and milestone in {f'M{i}' for i in range(7)}
    assert title and acceptance and status in {'DONE','OPEN','BLOCKED','PARTIAL'}
    tasks[key] = [] if deps == '-' else deps.split(',')
assert len(tasks) >= 30
def visit(key, path):
    assert key in tasks and key not in path, (key,path)
    for dep in tasks[key]: visit(dep, path | {key})
for key in tasks: visit(key,set())
for color in ['#FAF8F4','#FFFDFB','#2A3125','#E2C6D6','#F3E7ED','#C8281E']:
    assert color in (root/'docs/DESIGN_SYSTEM.md').read_text()
assert 'PAYMENT_MODE=disabled' in (root/'.env.example').read_text()
print(f'Foundation documentation/DAG checks passed: {len(tasks)} tasks. Runtime NOT tested.')
