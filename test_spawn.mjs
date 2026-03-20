import { spawn } from 'child_process';

const child = spawn('/usr/bin/python3.11', ['-c', `
import os, sys
print("PYTHONPATH:", os.environ.get("PYTHONPATH", "NONE"))
print("sys.path:", sys.path[:8])
print("Python:", sys.executable, sys.version[:10])
`], { stdio: 'pipe' });

child.stdout.on('data', d => console.log('stdout:', d.toString().trim()));
child.stderr.on('data', d => console.log('stderr:', d.toString().trim()));
child.on('close', code => console.log('exit:', code));
