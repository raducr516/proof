"""Build two agent-specific ZIPs and checksums from a reviewed checkout."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text())["version"]


def smoke(cli, work):
    """Capture a package script with the extracted copy, as a user would."""
    with tempfile.TemporaryDirectory(dir=work) as home:
        project, run = Path(home, "app"), Path(home, "run")
        project.mkdir()
        run.mkdir(mode=0o700)
        (project / "package.json").write_text('{"name":"app","scripts":{"test":"node --test one.test.mjs"}}')
        (project / "one.test.mjs").write_text("import test from 'node:test'; test('one', () => {})\n")
        (run / "brief.json").write_text(json.dumps({
            "run": "run", "ui": False, "base": None, "scope": "Stability", "stabilityOnly": True,
            "requirements": [{"id": "R1", "quote": "Run", "expect": "The suite runs"}]}))
        env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "NODE_TEST_CONTEXT")}
        result = subprocess.run(["node", cli, "init", run, "--no-git", "--", "npm", "test"],
                                cwd=project, env=env, capture_output=True, text=True)
        if result.returncode or json.loads(result.stdout)["suite"]["status"] != "PASS":
            raise ValueError("The package cannot capture npm test: " + result.stdout)


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise SystemExit("Use an empty output directory.")
    checksums = []
    with tempfile.TemporaryDirectory() as work:
        for agent in ("codex", "claude"):
            installed = subprocess.check_output(
                ["node", ROOT / "install.mjs", agent, work], text=True
            ).strip()
            skill = Path(installed)
            package = output / f"proof-{agent}-v{VERSION}.zip"
            sources = [skill / name for name in (
                "LICENSE", "SKILL.md", "agents/openai.yaml", "references/setup.md"
            )] + sorted(p for p in (skill / "scripts").iterdir() if p.suffix in (".mjs", ".cjs"))
            # A file left out here breaks the ZIP but not the checkout.
            missing = {p for p in skill.rglob("*") if p.is_file()} - set(sources)
            if missing:
                raise ValueError(f"Not packaged: {sorted(p.name for p in missing)}")
            with ZipFile(package, "x") as archive:
                for source in sources:
                    if source.is_symlink() or not source.is_file():
                        raise ValueError(f"Invalid source: {source.name}")
                    info = ZipInfo(source.relative_to(skill.parent).as_posix())
                    info.create_system = 3
                    info.external_attr = (0o100755 if source.name == "proof.mjs" else 0o100644) << 16
                    archive.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED)
            with ZipFile(package) as archive:
                extracted = Path(work) / agent
                archive.extractall(extracted)
                help_text = subprocess.check_output(
                    ["node", extracted / "proof/scripts/proof.mjs", "--help"], text=True
                )
                if not json.loads(help_text)["usage"]:
                    raise ValueError("Missing CLI usage")
                smoke(extracted / "proof/scripts/proof.mjs", Path(work))
            checksums.append(f"{hashlib.sha256(package.read_bytes()).hexdigest()}  {package.name}")
    (output / "SHA256SUMS").write_text("\n".join(checksums) + "\n")
    print("\n".join(checksums))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 scripts/release.py EMPTY_DIRECTORY")
    build(Path(sys.argv[1]))
