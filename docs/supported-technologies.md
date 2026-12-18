# Supported workflows

| Project | Setup | Service discovery |
|---|---|---|
| Node.js | npm, Yarn, pnpm and Bun. Declared workspaces share root installation. | First matching dev, start:dev, start or serve script, then named dev scripts as a fallback |
| Python with requirements.txt | pip in .venv or venv | Django, conventional Flask, FastAPI and Streamlit entry points |
| Standard Python package | pip install . for installable pyproject.toml projects | Conventional Python entry points |
| Poetry, Pipenv, uv, Conda | Manager-controlled install, sync or environment update | Manager run command |
| Java | Maven clean install or Gradle build, using available platform wrappers | Manual |
| Docker | Compose startup with explicit --docker | Use devset compose up, status or stop |
| Database clients and ORMs | Identification from dependency and file evidence | Opt-in loopback TCP check through doctor |
| Rust, Go, PHP, Ruby, C#, Dart, Swift and Elixir | Detection only | Manual |

Framework scores are hints. A repository can require additional manual configuration, migrations, private registry access or custom run commands. Node checks use installed direct package versions when available. After approval, setup loads the Yarn Plug'n'Play runtime in a child process to verify direct dependencies. Review project code before approving setup. Windows Bun projects with local file directory dependencies use the isolated linker. Python setup delegates marker evaluation to pip and checks local editable paths when pip reports them. Offline analysis may still recommend installation for complex requirements.
