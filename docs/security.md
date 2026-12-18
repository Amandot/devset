# Working with repositories

Review source and configuration before running setup or services. Use analysis and dry-run to inspect the plan first. Installation can execute package lifecycle hooks, Python build backends and Java wrappers. Running services executes project code. Docker Compose can start containers and mount host files.

The --ignore-scripts option applies to Node installation only. Yarn Plug'n'Play validation loads the project runtime in a child process after approval. Review that runtime before approving setup, including repeat runs. The runner accepts a restricted list of programs and validates configuration. Treat service definitions as executable project instructions.

Environment reports list key names. Child processes can print sensitive values, especially with verbose logging. Review logs before sharing.

Use devset clean --dry-run to inspect ownership records. The normal cleanup prompt can be bypassed with --yes. Cleanup removes whole tracked .venv directories including changes inside them. Keep user files elsewhere. Edited service configurations are preserved.
