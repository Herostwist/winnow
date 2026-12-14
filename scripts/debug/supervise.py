"""Run a long job in its own session and start it again (the command must resume) until it exits 0.

  python3 scripts/debug/supervise.py <name> <max restarts> <command...>

Log: logs/sup-<name>.log; pid of the supervisor: logs/sup-<name>.pid. Background priority.
"""
import os, subprocess, sys, time
name, limit, cmd = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
if os.environ.get('WJ_SUP') != '1':
    p = subprocess.Popen([sys.executable, os.path.abspath(__file__), *sys.argv[1:]], env={**os.environ, 'WJ_SUP': '1'}, start_new_session=True, stdin=subprocess.DEVNULL, stdout=open(f'logs/sup-{name}.log', 'a'), stderr=subprocess.STDOUT)
    open(f'logs/sup-{name}.pid', 'w').write(f'{p.pid}\n'); print(name, p.pid); sys.exit()
for n in range(limit + 1):
    print(time.strftime('%H:%M:%S'), 'start', n, flush=True)
    rc = subprocess.call([*([] if os.environ.get('NORMAL') else ['taskpolicy', '-b']), 'nice', '-n', '15', *cmd])
    print(time.strftime('%H:%M:%S'), 'exit', rc, flush=True)
    if rc == 0: break
    time.sleep(20)
print('SUPERVISOR DONE rc', rc, flush=True)
