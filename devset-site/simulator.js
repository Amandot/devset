const P = {
  full: {
    name: 'fullstack-app',
    type: 'FULLSTACK',
    example: true,
    comps: [
      { n: 'frontend', lang: 'TypeScript', fw: 'Vite', pm: 'npm', rt: 'Node.js', cmd: 'npm install' },
      { n: 'backend', lang: 'Python', fw: 'Django', pm: 'pip', rt: 'Python', py: 1, cmd: 'python -m pip install -r requirements.txt' }
    ],
    svc: ['[FRONTEND] npm run dev → http://localhost:5173', '[BACKEND] python manage.py runserver → http://localhost:8000']
  },
  next: {
    name: 'shop-web',
    type: 'FRONTEND',
    example: true,
    comps: [{ n: 'shop-web', lang: 'TypeScript', fw: 'Next.js', pm: 'pnpm', rt: 'Node.js', cmd: 'pnpm install --frozen-lockfile' }],
    svc: ['[SHOP-WEB] pnpm run dev → http://localhost:3000']
  },
  dj: {
    name: 'api',
    type: 'BACKEND',
    example: true,
    comps: [{ n: 'api', lang: 'Python', fw: 'Django', pm: 'pip', rt: 'Python', py: 1, cmd: 'python -m pip install -r requirements.txt' }],
    svc: ['[API] python manage.py runserver → http://localhost:8000']
  }
};

function buildPlan(p, s) {
  const st = [];
  [...new Set(p.comps.flatMap(c => c.py ? [c.rt] : [c.rt, c.pm]))].forEach(r => st.push({ t: `Verify ${r} runtime installation`, k: 'rt' }));
  const act = [];
  if (p.example && !s.env) act.push({ t: 'Create .env configuration (copy from .env.example)' });
  p.comps.forEach(c => {
    if (c.py && !s.venv) act.push({ t: `Create Python virtual environment (.venv) for ${c.n}`, c: 'python -m venv .venv', d: c.n });
  });
  p.comps.forEach(c => {
    if (!s.deps || (c.py && !s.venv)) act.push({ t: `Install ${c.n} dependencies (${c.pm})`, c: c.cmd, d: c.n });
  });
  if (!act.length) return [];
  return [...st, ...act, { t: 'Validate environment and dependency setup' }];
}

