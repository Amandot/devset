# How detection works

The definitions in src/detectors/rules.ts assign weights to filenames, dependencies and selected content. Scores at the confirmation threshold are confirmed. Lower scores above the minimum are candidates. A framework suggestion does not prove the project will start.

The scanner associates each file with its nearest manifest directory. Analysis reads nested .gitignore files, skips symlinks and common build outputs, and yields between file batches. The synchronous scanDirectory API remains available.

Node lockfiles and packageManager declarations choose the installer. Conflicting managers block execution. Declared workspace globs and exclusions determine which child packages share a root install. Direct dependencies are checked locally. A manifest fingerprint is written after validated installs.

Python planning inspects local distribution metadata and does not invoke pip. Requirement includes are followed within the component. Complex declarations can force an install. Verification of pip environments uses pip check and machine-readable pip reports for requirements files. A standard Python package is checked by its project name. Manager-owned environments are verified through their run command.

Compose service names come from the YAML services mapping. Database hints use dependency names, file extensions and template contents. Neither check connects to a database.
